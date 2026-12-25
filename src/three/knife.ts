import * as THREE from 'three';

export const KNIFE_PIVOT_X = 0.74;

/** Brushed stainless paring knife with a curved spine, bright edge, bolster and walnut handle. */
export function buildKnife(woodTex: THREE.Texture) {
  const group = new THREE.Group();
  const parts = new THREE.Group();
  parts.position.x = -KNIFE_PIVOT_X;
  group.add(parts);

  const steel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c8ced4'),
    metalness: 1,
    roughness: 0.24,
    clearcoat: 0.4,
    clearcoatRoughness: 0.18,
    envMapIntensity: 2.1,
  });
  const edgeSteel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f6f8fa'),
    metalness: 1,
    roughness: 0.06,
    envMapIntensity: 2.8,
  });
  const bolsterMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#b7bdc4'),
    metalness: 1,
    roughness: 0.3,
    envMapIntensity: 1.8,
  });
  const wood = new THREE.MeshPhysicalMaterial({
    map: woodTex,
    color: new THREE.Color('#c9b6ac'),
    metalness: 0,
    roughness: 0.48,
    clearcoat: 0.32,
    clearcoatRoughness: 0.4,
    envMapIntensity: 0.7,
  });
  const brass = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c7a36a'),
    metalness: 1,
    roughness: 0.3,
    envMapIntensity: 1.8,
  });

  // blade silhouette in XY, edge facing -Y, tip at +X
  const s = new THREE.Shape();
  s.moveTo(0, 0.145);
  s.bezierCurveTo(0.38, 0.165, 0.98, 0.155, 1.3, 0.098);
  s.quadraticCurveTo(1.44, 0.07, 1.53, 0.012);
  s.quadraticCurveTo(1.45, -0.03, 1.25, -0.08);
  s.bezierCurveTo(0.92, -0.152, 0.46, -0.174, 0, -0.158);
  s.quadraticCurveTo(-0.035, -0.002, 0, 0.145);
  const bladeGeo = new THREE.ExtrudeGeometry(s, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 20,
  });
  bladeGeo.translate(0, 0, -0.009);
  const blade = new THREE.Mesh(bladeGeo, steel);
  blade.castShadow = true;
  parts.add(blade);

  // bright cutting bevel
  const edgePts = [
    new THREE.Vector3(0, -0.158, 0),
    new THREE.Vector3(0.32, -0.17, 0),
    new THREE.Vector3(0.7, -0.162, 0),
    new THREE.Vector3(1.02, -0.132, 0),
    new THREE.Vector3(1.3, -0.07, 0),
    new THREE.Vector3(1.5, 0.004, 0),
  ];
  const edgeCurve = new THREE.CatmullRomCurve3(edgePts, false, 'catmullrom', 0.2);
  const edgeGeo = new THREE.TubeGeometry(edgeCurve, 56, 0.0075, 6, false);
  const edge = new THREE.Mesh(edgeGeo, edgeSteel);
  parts.add(edge);

  // spine highlight (subtle brushed shine)
  const spinePts = [
    new THREE.Vector3(0.02, 0.146, 0.013),
    new THREE.Vector3(0.42, 0.164, 0.013),
    new THREE.Vector3(1.0, 0.152, 0.013),
    new THREE.Vector3(1.32, 0.096, 0.008),
  ];
  const spineGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spinePts, false, 'catmullrom', 0.2), 32, 0.0055, 5, false);
  const spine = new THREE.Mesh(spineGeo, edgeSteel);
  parts.add(spine);

  // forged bolster
  const bolsterGeo = new THREE.CylinderGeometry(0.108, 0.1, 0.19, 28, 1);
  bolsterGeo.rotateZ(Math.PI / 2);
  bolsterGeo.scale(1, 0.92, 1);
  const bolster = new THREE.Mesh(bolsterGeo, bolsterMat);
  bolster.position.set(-0.062, 0.002, 0);
  bolster.castShadow = true;
  parts.add(bolster);

  // polished ferrule ring
  const ferruleGeo = new THREE.CylinderGeometry(0.094, 0.094, 0.026, 28);
  ferruleGeo.rotateZ(Math.PI / 2);
  ferruleGeo.scale(1, 0.94, 1);
  const ferrule = new THREE.Mesh(ferruleGeo, brass);
  ferrule.position.set(-0.17, 0.002, 0);
  parts.add(ferrule);

  // walnut handle
  const handleTex = woodTex.clone();
  handleTex.wrapS = THREE.RepeatWrapping;
  handleTex.wrapT = THREE.RepeatWrapping;
  handleTex.repeat.set(2.4, 1);
  handleTex.needsUpdate = true;
  wood.map = handleTex;
  const handleGeo = new THREE.CapsuleGeometry(0.088, 0.46, 6, 22);
  handleGeo.rotateZ(Math.PI / 2);
  handleGeo.scale(1, 0.9, 1.05);
  const handle = new THREE.Mesh(handleGeo, wood);
  handle.position.set(-0.49, 0.0, 0);
  handle.castShadow = true;
  parts.add(handle);

  // rivets on both faces
  for (const x of [-0.34, -0.62]) {
    for (const z of [-0.089, 0.089]) {
      const rv = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 18).rotateX(Math.PI / 2), brass);
      rv.position.set(x, 0.002, z);
      parts.add(rv);
    }
  }

  group.visible = false;
  return { group, handleTex };
}
