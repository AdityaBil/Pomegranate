import * as THREE from 'three';

/**
 * Fixed material slot layout shared by all sliced chunks so multi-material
 * geometries can be split, merged, and re-sliced arbitrarily.
 */
export const SLICE_MAT_RIND = 0;
export const SLICE_MAT_PITH = 1;
export const SLICE_MAT_CUT = 2;
export const SLICE_MAT_SIDE = 3;
export const SLICE_MAT_MEMBRANE = 4;
export const SLICE_MAT_CROWN = 5;
export const SLICE_MAT_PITH_DISK = 6;
export const SLICE_MAT_COUNT = 7;

export interface SliceSourcePart {
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  /** Maps each geometry group's materialIndex to one of SLICE_MAT_* indices. */
  slotMap: number[];
}

export interface SlicedGeoBundle {
  posGeo: THREE.BufferGeometry | null;
  negGeo: THREE.BufferGeometry | null;
  posTriCount: number;
  negTriCount: number;
  posCentroid: THREE.Vector3;
  negCentroid: THREE.Vector3;
  capSegments: Array<[THREE.Vector3, THREE.Vector3]>;
}

interface VertexData {
  px: number;
  py: number;
  pz: number;
  nx: number;
  ny: number;
  nz: number;
  u: number;
  v: number;
  r: number;
  g: number;
  b: number;
}

interface Bucket {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
}

function makeBucket(): Bucket {
  return { pos: [], norm: [], uv: [], col: [] };
}

function pushTri(b: Bucket, a: VertexData, c: VertexData, d: VertexData) {
  b.pos.push(a.px, a.py, a.pz, c.px, c.py, c.pz, d.px, d.py, d.pz);
  b.norm.push(a.nx, a.ny, a.nz, c.nx, c.ny, c.nz, d.nx, d.ny, d.nz);
  b.uv.push(a.u, a.v, c.u, c.v, d.u, d.v);
  b.col.push(a.r, a.g, a.b, c.r, c.g, c.b, d.r, d.g, d.b);
}

function lerpVert(a: VertexData, b: VertexData, t: number): VertexData {
  const it = 1 - t;
  let nx = a.nx * it + b.nx * t;
  let ny = a.ny * it + b.ny * t;
  let nz = a.nz * it + b.nz * t;
  const nl = Math.hypot(nx, ny, nz);
  if (nl > 1e-6) {
    nx /= nl;
    ny /= nl;
    nz /= nl;
  } else {
    nx = 0;
    ny = 1;
    nz = 0;
  }
  return {
    px: a.px * it + b.px * t,
    py: a.py * it + b.py * t,
    pz: a.pz * it + b.pz * t,
    nx,
    ny,
    nz,
    u: a.u * it + b.u * t,
    v: a.v * it + b.v * t,
    r: a.r * it + b.r * t,
    g: a.g * it + b.g * t,
    b: a.b * it + b.b * t,
  };
}

function buildCombinedGeometry(buckets: Bucket[]): { geo: THREE.BufferGeometry | null; triCount: number; centroid: THREE.Vector3 } {
  let totalVerts = 0;
  for (const b of buckets) totalVerts += b.pos.length / 3;
  if (totalVerts < 3) {
    return { geo: null, triCount: 0, centroid: new THREE.Vector3() };
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const geo = new THREE.BufferGeometry();

  let vOffset = 0;
  let cx = 0, cy = 0, cz = 0;
  for (let slot = 0; slot < buckets.length; slot++) {
    const b = buckets[slot];
    const count = b.pos.length / 3;
    if (count === 0) continue;
    positions.set(b.pos, vOffset * 3);
    normals.set(b.norm, vOffset * 3);
    uvs.set(b.uv, vOffset * 2);
    colors.set(b.col, vOffset * 3);
    for (let i = 0; i < b.pos.length; i += 3) {
      cx += b.pos[i];
      cy += b.pos[i + 1];
      cz += b.pos[i + 2];
    }
    geo.addGroup(vOffset, count, slot);
    vOffset += count;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();

  return {
    geo,
    triCount: Math.floor(totalVerts / 3),
    centroid: new THREE.Vector3(cx / totalVerts, cy / totalVerts, cz / totalVerts),
  };
}

/**
 * Merges multiple transformed source meshes (base, petals, septa, cap, crown) into a single
 * unified multi-group BufferGeometry in the target frame. Used once on the first manual slice.
 */
export function mergePartsToUnified(parts: SliceSourcePart[]): THREE.BufferGeometry {
  const buckets: Bucket[] = Array.from({ length: SLICE_MAT_COUNT }, makeBucket);
  const _p = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const _nm = new THREE.Matrix3();

  for (const part of parts) {
    const g = part.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    if (!pos) continue;
    const norm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    const idx = g.index;
    _nm.getNormalMatrix(part.matrix);

    const groups = g.groups.length > 0 ? g.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    const read = (vi: number): VertexData => {
      _p.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(part.matrix);
      if (norm) {
        _n.set(norm.getX(vi), norm.getY(vi), norm.getZ(vi)).applyMatrix3(_nm).normalize();
      } else {
        _n.set(0, 1, 0);
      }
      return {
        px: _p.x,
        py: _p.y,
        pz: _p.z,
        nx: _n.x,
        ny: _n.y,
        nz: _n.z,
        u: uv ? uv.getX(vi) : 0,
        v: uv ? uv.getY(vi) : 0,
        r: col ? col.getX(vi) : 1,
        g: col ? col.getY(vi) : 1,
        b: col ? col.getZ(vi) : 1,
      };
    };

    for (const grp of groups) {
      const slotIdx = part.slotMap[grp.materialIndex ?? 0] ?? SLICE_MAT_RIND;
      const bucket = buckets[slotIdx];
      const end = grp.start + grp.count;
      for (let i = grp.start; i + 2 < end; i += 3) {
        const i0 = idx ? idx.getX(i) : i;
        const i1 = idx ? idx.getX(i + 1) : i + 1;
        const i2 = idx ? idx.getX(i + 2) : i + 2;
        pushTri(bucket, read(i0), read(i1), read(i2));
      }
    }
  }

  return buildCombinedGeometry(buckets).geo ?? new THREE.BufferGeometry();
}

function signedArea2D(pts: THREE.Vector2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a * 0.5;
}

function pointInPolygon2D(pt: THREE.Vector2, poly: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = (yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Stitches unordered 2D boundary segments into clean closed polygon loops.
 * Bridges tiny micro-gaps (such as the 0.003 rad seam between adjacent pomegranate petals)
 * using greedy nearest-endpoint snapping so hollow rind rings stay watertight.
 */
function stitchLoops2D(rawSegs: Array<[THREE.Vector2, THREE.Vector2]>): THREE.Vector2[][] {
  // Filter degenerate zero-length segments
  const segs: Array<[THREE.Vector2, THREE.Vector2]> = [];
  for (const [a, b] of rawSegs) {
    if (a.distanceToSquared(b) > 1e-7) segs.push([a, b]);
  }
  if (segs.length < 3) return [];

  const used = new Uint8Array(segs.length);
  const loops: THREE.Vector2[][] = [];
  const SNAP_CLOSE_SQ = 0.018 * 0.018;
  const GAP_BRIDGE_SQ = 0.032 * 0.032;

  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const loop: THREE.Vector2[] = [segs[s][0].clone(), segs[s][1].clone()];

    for (let iter = 0; iter < segs.length + 2; iter++) {
      const head = loop[loop.length - 1];
      const start = loop[0];

      // Close loop when returning to start once we have at least 3 edges
      if (loop.length >= 4 && head.distanceToSquared(start) < 0.006 * 0.006) {
        loop.pop();
        break;
      }

      let bestIdx = -1;
      let bestRev = false;
      let bestD2 = GAP_BRIDGE_SQ;

      for (let j = 0; j < segs.length; j++) {
        if (used[j]) continue;
        const dA = head.distanceToSquared(segs[j][0]);
        if (dA < bestD2) {
          bestD2 = dA;
          bestIdx = j;
          bestRev = false;
          if (bestD2 < 1e-7) break;
        }
        const dB = head.distanceToSquared(segs[j][1]);
        if (dB < bestD2) {
          bestD2 = dB;
          bestIdx = j;
          bestRev = true;
          if (bestD2 < 1e-7) break;
        }
      }

      // If closing back to start is closer than chaining another segment, close now
      if (loop.length >= 3 && head.distanceToSquared(start) < Math.min(bestD2, SNAP_CLOSE_SQ)) {
        break;
      }

      if (bestIdx === -1) break;
      used[bestIdx] = 1;
      const nextPt = bestRev ? segs[bestIdx][0] : segs[bestIdx][1];
      if (head.distanceToSquared(nextPt) > 1e-6) {
        loop.push(nextPt.clone());
      }
      if (loop.length >= 4 && loop[loop.length - 1].distanceToSquared(start) < 0.008 * 0.008) {
        loop.pop();
        break;
      }
    }

    if (loop.length >= 3 && loop[0].distanceToSquared(loop[loop.length - 1]) < 0.14 * 0.14) {
      // Remove near-collinear duplicate vertices for clean triangulation
      const cleaned: THREE.Vector2[] = [];
      for (let i = 0; i < loop.length; i++) {
        const prev = cleaned.length > 0 ? cleaned[cleaned.length - 1] : loop[loop.length - 1];
        if (loop[i].distanceToSquared(prev) > 0.0015 * 0.0015) cleaned.push(loop[i]);
      }
      if (cleaned.length >= 3 && Math.abs(signedArea2D(cleaned)) > 0.004) {
        loops.push(cleaned);
      }
    }
  }
  return loops;
}

/**
 * Generates capped cross-section triangles on both sides of the cut plane.
 * Uses nesting-depth classification so thick-walled rind rings automatically
 * keep the inner fruit cavity open (revealing the ruby arils inside!).
 */
function buildCapTriangles(
  segments: Array<[THREE.Vector3, THREE.Vector3]>,
  plane: THREE.Plane,
  posCutBucket: Bucket,
  negCutBucket: Bucket,
) {
  if (segments.length < 3) return;
  const N = plane.normal.clone().normalize();
  const origin = N.clone().multiplyScalar(-plane.constant);

  // Orthonormal basis (U, V) on the cut plane with U × V = N
  const ref = Math.abs(N.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const U = new THREE.Vector3().crossVectors(ref, N).normalize();
  const V = new THREE.Vector3().crossVectors(N, U).normalize();

  const segs2D: Array<[THREE.Vector2, THREE.Vector2]> = [];
  const tmp = new THREE.Vector3();
  for (const [pA, pB] of segments) {
    tmp.copy(pA).sub(origin);
    const a2 = new THREE.Vector2(tmp.dot(U), tmp.dot(V));
    tmp.copy(pB).sub(origin);
    const b2 = new THREE.Vector2(tmp.dot(U), tmp.dot(V));
    segs2D.push([a2, b2]);
  }

  const loops = stitchLoops2D(segs2D);
  if (loops.length === 0) return;

  // Sort loops largest area first for robust nesting classification
  const info = loops.map((pts) => {
    const area = Math.abs(signedArea2D(pts));
    const centroid = new THREE.Vector2();
    for (const p of pts) centroid.add(p);
    centroid.multiplyScalar(1 / pts.length);
    return { pts, area, centroid, depth: 0, parent: -1 };
  });
  info.sort((a, b) => b.area - a.area);

  for (let i = 0; i < info.length; i++) {
    let depth = 0;
    let parent = -1;
    // Test a vertex on the loop (more reliable than centroid for C-shapes)
    const testPt = info[i].pts[0];
    for (let j = 0; j < i; j++) {
      if (info[j].area > info[i].area * 1.05 && pointInPolygon2D(testPt, info[j].pts)) {
        depth++;
        parent = j;
      }
    }
    info[i].depth = depth;
    info[i].parent = parent;
  }

  const emitRegion = (outerPts: THREE.Vector2[], holeArrays: THREE.Vector2[][], centroid: THREE.Vector2) => {
    // Ensure outer CCW, holes CW for THREE.ShapeUtils.triangulateShape
    const outer = signedArea2D(outerPts) < 0 ? [...outerPts].reverse() : [...outerPts];
    const holes = holeArrays.map((h) => (signedArea2D(h) > 0 ? [...h].reverse() : [...h]));

    let tris: number[][];
    try {
      tris = THREE.ShapeUtils.triangulateShape(outer, holes);
    } catch {
      return;
    }
    if (!tris || tris.length === 0) return;

    const allPts: THREE.Vector2[] = [...outer];
    const holeVertexSet = new Set<number>();
    for (const h of holes) {
      const start = allPts.length;
      for (let k = 0; k < h.length; k++) {
        allPts.push(h[k]);
        holeVertexSet.add(start + k);
      }
    }

    const worldPts = allPts.map((pt) => origin.clone().addScaledVector(U, pt.x).addScaledVector(V, pt.y));
    const toVert = (idx: number, nx: number, ny: number, nz: number): VertexData => {
      const wp = worldPts[idx];
      const p2 = allPts[idx];
      const inner = holeVertexSet.has(idx);
      // Subtle ruby staining near the inner pith wall vs creamy outer pith
      const r = inner ? 0.94 : 0.98;
      const g = inner ? 0.80 : 0.93;
      const b = inner ? 0.72 : 0.83;
      return {
        px: wp.x,
        py: wp.y,
        pz: wp.z,
        nx,
        ny,
        nz,
        u: (p2.x - centroid.x) * 0.55 + 0.5,
        v: (p2.y - centroid.y) * 0.55 + 0.5,
        r,
        g,
        b,
      };
    };

    for (const [i0, i1, i2] of tris) {
      // Positive half faces -N (reversed winding); negative half faces +N (CCW winding)
      const np0 = toVert(i0, N.x, N.y, N.z);
      const np1 = toVert(i1, N.x, N.y, N.z);
      const np2 = toVert(i2, N.x, N.y, N.z);
      pushTri(negCutBucket, np0, np1, np2);

      const pp0 = toVert(i0, -N.x, -N.y, -N.z);
      const pp1 = toVert(i1, -N.x, -N.y, -N.z);
      const pp2 = toVert(i2, -N.x, -N.y, -N.z);
      pushTri(posCutBucket, pp0, pp2, pp1);
    }
  };

  for (let i = 0; i < info.length; i++) {
    if (info[i].depth % 2 !== 0) continue; // holes are attached to their even-depth parent
    const holes: THREE.Vector2[][] = [];
    for (let j = i + 1; j < info.length; j++) {
      if (info[j].depth === info[i].depth + 1 && info[j].parent === i) {
        holes.push(info[j].pts);
      }
    }
    emitRegion(info[i].pts, holes, info[i].centroid);
  }
}

/**
 * Slices a unified multi-material BufferGeometry along an arbitrary THREE.Plane (in the
 * geometry's own local coordinate frame), capping the open cross-sections on both halves
 * with the creamy wet pith `SLICE_MAT_CUT` material.
 */
export function sliceUnifiedGeometry(geo: THREE.BufferGeometry, localPlane: THREE.Plane): SlicedGeoBundle {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  const idx = geo.index;

  const posBuckets: Bucket[] = Array.from({ length: SLICE_MAT_COUNT }, makeBucket);
  const negBuckets: Bucket[] = Array.from({ length: SLICE_MAT_COUNT }, makeBucket);
  const capSegments: Array<[THREE.Vector3, THREE.Vector3]> = [];

  const groups = geo.groups.length > 0 ? geo.groups : [{ start: 0, count: idx ? idx.count : posAttr.count, materialIndex: 0 }];
  const EPS = 1e-5;

  const readVert = (vi: number): VertexData => ({
    px: posAttr.getX(vi),
    py: posAttr.getY(vi),
    pz: posAttr.getZ(vi),
    nx: normAttr ? normAttr.getX(vi) : 0,
    ny: normAttr ? normAttr.getY(vi) : 1,
    nz: normAttr ? normAttr.getZ(vi) : 0,
    u: uvAttr ? uvAttr.getX(vi) : 0,
    v: uvAttr ? uvAttr.getY(vi) : 0,
    r: colAttr ? colAttr.getX(vi) : 1,
    g: colAttr ? colAttr.getY(vi) : 1,
    b: colAttr ? colAttr.getZ(vi) : 1,
  });

  const N = localPlane.normal;
  const C = localPlane.constant;
  const distOf = (v: VertexData) => N.x * v.px + N.y * v.py + N.z * v.pz + C;

  const intersect = (a: VertexData, b: VertexData, da: number, db: number) => {
    const t = Math.max(0, Math.min(1, da / (da - db)));
    return lerpVert(a, b, t);
  };

  for (const grp of groups) {
    const slot = Math.min(SLICE_MAT_COUNT - 1, Math.max(0, grp.materialIndex ?? 0));
    const pb = posBuckets[slot];
    const nb = negBuckets[slot];
    // Thin interior membranes don't contribute closed shell cap boundaries
    const recordCap = slot === SLICE_MAT_RIND || slot === SLICE_MAT_PITH || slot === SLICE_MAT_CUT || slot === SLICE_MAT_SIDE || slot === SLICE_MAT_PITH_DISK;
    const end = grp.start + grp.count;

    for (let i = grp.start; i + 2 < end; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;

      const v0 = readVert(i0);
      const v1 = readVert(i1);
      const v2 = readVert(i2);
      const d0 = distOf(v0);
      const d1 = distOf(v1);
      const d2 = distOf(v2);

      const p0 = d0 > EPS ? 1 : d0 < -EPS ? -1 : 0;
      const p1 = d1 > EPS ? 1 : d1 < -EPS ? -1 : 0;
      const p2 = d2 > EPS ? 1 : d2 < -EPS ? -1 : 0;

      if (p0 >= 0 && p1 >= 0 && p2 >= 0) {
        pushTri(pb, v0, v1, v2);
        continue;
      }
      if (p0 <= 0 && p1 <= 0 && p2 <= 0) {
        pushTri(nb, v0, v1, v2);
        continue;
      }

      // Split triangle using Sutherland-Hodgman style clipping preserving original winding
      const verts = [v0, v1, v2];
      const dists = [d0, d1, d2];
      const posPoly: VertexData[] = [];
      const negPoly: VertexData[] = [];
      const crossPts: THREE.Vector3[] = [];

      for (let e = 0; e < 3; e++) {
        const a = verts[e];
        const b = verts[(e + 1) % 3];
        const da = dists[e];
        const db = dists[(e + 1) % 3];
        const aInPos = da >= -EPS;
        const aInNeg = da <= EPS;

        if (aInPos) posPoly.push(a);
        if (aInNeg) negPoly.push(a);

        if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) {
          const hit = intersect(a, b, da, db);
          posPoly.push(hit);
          negPoly.push(hit);
          crossPts.push(new THREE.Vector3(hit.px, hit.py, hit.pz));
        } else if (Math.abs(da) <= EPS) {
          crossPts.push(new THREE.Vector3(a.px, a.py, a.pz));
        }
      }

      for (let k = 1; k + 1 < posPoly.length; k++) {
        pushTri(pb, posPoly[0], posPoly[k], posPoly[k + 1]);
      }
      for (let k = 1; k + 1 < negPoly.length; k++) {
        pushTri(nb, negPoly[0], negPoly[k], negPoly[k + 1]);
      }

      if (recordCap && crossPts.length >= 2) {
        // Pick the two most distant crossing points
        let a = crossPts[0], b = crossPts[1];
        let bestD2 = a.distanceToSquared(b);
        for (let x = 0; x < crossPts.length; x++) {
          for (let y = x + 1; y < crossPts.length; y++) {
            const d2 = crossPts[x].distanceToSquared(crossPts[y]);
            if (d2 > bestD2) {
              bestD2 = d2;
              a = crossPts[x];
              b = crossPts[y];
            }
          }
        }
        if (bestD2 > 1e-7) capSegments.push([a, b]);
      }
    }
  }

  // Cap open cross-sections on both halves
  if (capSegments.length >= 3) {
    buildCapTriangles(capSegments, localPlane, posBuckets[SLICE_MAT_CUT], negBuckets[SLICE_MAT_CUT]);
  }

  const posOut = buildCombinedGeometry(posBuckets);
  const negOut = buildCombinedGeometry(negBuckets);
  return {
    posGeo: posOut.geo,
    negGeo: negOut.geo,
    posTriCount: posOut.triCount,
    negTriCount: negOut.triCount,
    posCentroid: posOut.centroid,
    negCentroid: negOut.centroid,
    capSegments,
  };
}
