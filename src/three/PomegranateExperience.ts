import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import type { InteractionMode, Stage, UiState } from '../types';
import { BackgroundLattice } from './BackgroundLattice';
import { Droplets } from './Droplets';
import { createStudioEnvironment } from './environment';
import { FloorStage } from './FloorStage';
import { FreeKnifeController, type FreeKnifeCallbacks } from './FreeKnifeController';
import {
  BASE_BOTTOM,
  bodyRadius,
  buildBaseGeometry,
  buildCapGeometry,
  buildCrownGeometry,
  buildPetalGeometry,
  buildSeptaGeometry,
  createArilGeometry,
  createArilLayout,
  CUT_Y,
  FLOOR_LOCAL,
  FLOOR_Y,
  FRUIT_Y,
  hingeFor,
  sectorCenter,
  SECTOR_SPAN,
  shellOffsetAt,
  type PetalBuild,
} from './fruitGeometry';
import { buildKnife, KNIFE_PIVOT_X } from './knife';
import {
  createArilOuterMaterial,
  createArilSeedMaterial,
  createCrownMaterial,
  createCutMaterial,
  createDissolveUniforms,
  createMembraneMaterial,
  createPithDiskMaterial,
  createPithMaterial,
  createRindMaterial,
  createSideMaterial,
  type FruitMaterials,
} from './materials';
import { mergePartsToUnified, sliceUnifiedGeometry, type SliceSourcePart } from './meshSlicer';
import { ParticleNebula } from './ParticleNebula';
import { PostFX } from './PostFX';
import { SeedPicker, type SeedPickerCallbacks } from './SeedPicker';
import {
  createContactShadowTexture,
  createPithDiskTexture,
  createPithTexture,
  createRindTextures,
  createSlateTextures,
  createWoodTexture,
} from './textures';
import { clamp, damp, easeInCubic, easeInOut, easeOutCubic, lerp, mulberry32, smoothstep } from './utils';

const DEG = Math.PI / 180;
const AR_IN = 0;
const AR_FALL = 1;
const AR_REST = 2;
const AR_CRUSH = 3;
const AR_HIDDEN = 4;
const AR_EXPLODE = 5;
const AR_CAM = 6;
const AR_GRABBED = 7;

const MAX_SLICE_CHUNKS = 6;

const SLICE_DURATION = 2.05;
const MAX_DT = 1 / 30;
const BLOOM_ANGLES = [0.46, 0.78, 1.0];
const BLOOM_RELEASE = [64, 104, 136];
const CAP_LIFT_DURATION = 2.25;
// the sliced cap lands upside-down, tilted so its pith cross-section faces the viewer
const CAP_REST = new THREE.Vector3(1.62, FLOOR_LOCAL + 0.78, -0.45);
const CAP_REST_NARROW = new THREE.Vector3(1.34, FLOOR_LOCAL + 0.78, -0.85);
const CAP_REST_EULER = new THREE.Euler(-2.6, 0.4, 0.14);

const _m4 = new THREE.Matrix4();
const _m4Inv = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const _camDir = new THREE.Vector3();
const _ray = new THREE.Raycaster();
const _unwarped = new THREE.Vector2();
const _sample = new THREE.Vector3();
const _col = new THREE.Color();
const _far = new THREE.Vector3(99, 99, 99);
const _cutPlane = new THREE.Plane();
const _localPlane = new THREE.Plane();

export interface EngineOptions {
  onReady: () => void;
  onState: (state: UiState) => void;
  onExplodeBurst: (snapshotUrl: string | null) => void;
  onContextLost: () => void;
  onFirstInteraction: () => void;
}

interface SliceChunk {
  id: number;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  angVel: THREE.Vector3;
  settled: boolean;
  anchored: boolean;
  halfHeight: number;
  radius: number;
  localCenter: THREE.Vector3;
  triCount: number;
  bobPhase: number;
}

interface PetalRT {
  index: number;
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  septa: THREE.Mesh;
  basePos: THREE.Vector3;
  axis: THREE.Vector3;
  centerAngle: number;
  angle: number;
  vel: number;
  target: number;
  pending: number | null;
  delay: number;
}

interface ReleaseJob {
  i: number;
  at: number;
  vx: number;
  vy: number;
  vz: number;
}

interface DelayedEvent {
  at: number;
  fn: () => void;
}

export class PomegranateExperience {
  readonly sound = new SoundEngine();

  private readonly container: HTMLElement;
  private readonly opts: EngineOptions;
  private readonly lowPower: boolean;
  private readonly arilTarget: number;
  private readonly particleCap: number;
  private readonly dprCap: number;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private post!: PostFX;
  private envTex!: THREE.Texture;
  private keyLight!: THREE.SpotLight;
  private rimLight!: THREE.SpotLight;
  private mq!: MediaQueryList;

  private floor!: FloorStage;
  private lattice!: BackgroundLattice;
  private nebula!: ParticleNebula;
  private droplets!: Droplets;
  private knifeGroup!: THREE.Group;

  private mats!: FruitMaterials;
  private textures: THREE.Texture[] = [];
  private disposables: Array<{ dispose(): void }> = [];

  private fruitGroup!: THREE.Group;
  private baseMesh!: THREE.Mesh;
  private petals: PetalRT[] = [];
  private capGroup!: THREE.Group;
  private capMesh!: THREE.Mesh;
  private crownMesh!: THREE.Mesh;
  private arilOuter!: THREE.InstancedMesh;
  private arilInner!: THREE.InstancedMesh;
  private arilCount = 0;

  private arilState!: Uint8Array;
  private arilBase: THREE.Vector3[] = [];
  private arilBaseQuat: THREE.Quaternion[] = [];
  private arilDynQuat: THREE.Quaternion[] = [];
  private arilScale: THREE.Vector3[] = [];
  private arilPos: THREE.Vector3[] = [];
  private arilVel: THREE.Vector3[] = [];
  private arilAngVel: THREE.Vector3[] = [];
  private arilBounce!: Uint8Array;
  private arilIntact!: Uint8Array;
  private arilCrushT!: Float32Array;
  private arilRestT!: Float32Array;
  private arilChunk!: Int16Array;
  private arilChunkLocalPos: THREE.Vector3[] = [];
  private arilChunkLocalQuat: THREE.Quaternion[] = [];

  // modular interaction subsystems
  private seedPicker!: SeedPicker;
  private freeKnife!: FreeKnifeController;
  private sliceMats: THREE.Material[] = [];
  private chunks: SliceChunk[] = [];
  private chunkNextId = 1;
  private customSliced = false;
  private capIncludedInChunks = false;
  private mode: InteractionMode = 'orbit';
  private seedsPicked = 0;
  private cutsMade = 0;
  private pendingSnapshot = false;
  private coarsePointer = false;
  private rightDragging = false;
  private shiftGrabbing = false;

  private shardMesh!: THREE.InstancedMesh;
  private shardBase: THREE.Vector3[] = [];
  private shardPos: THREE.Vector3[] = [];
  private shardVel: THREE.Vector3[] = [];
  private shardQuat: THREE.Quaternion[] = [];
  private shardAxis: THREE.Vector3[] = [];
  private shardSpin: number[] = [];
  private shardScale: number[] = [];
  private shardLife: number[] = [];
  private shardBounce!: Uint8Array;
  private shardCount = 0;

  private petalSimPos: THREE.Vector3[] = [];
  private petalSimVel: THREE.Vector3[] = [];
  private petalSimQuat: THREE.Quaternion[] = [];
  private petalSimAxis: THREE.Vector3[] = [];
  private petalSimSpin: number[] = [];
  private petalSimSettled: boolean[] = [];
  private capSimPos = new THREE.Vector3();
  private capSimVel = new THREE.Vector3();
  private capSimQuat = new THREE.Quaternion();
  private capSimAxis = new THREE.Vector3(1, 0.3, 0.2).normalize();
  private capSimSpin = 0;
  private capSimSettled = true;

  private readonly diss = createDissolveUniforms();
  private readonly rng = mulberry32(99173);
  private readonly dropletColors = [
    new THREE.Color('#e31c3d'),
    new THREE.Color('#ff4d68'),
    new THREE.Color('#b0061e'),
    new THREE.Color('#ff7387'),
  ];
  private readonly rindPalette = ['#6a0e1a', '#4a0912', '#7f1420', '#7a4026', '#8f1b26', '#560b15', '#7e3b28'].map(
    (h) => new THREE.Color(h),
  );
  private readonly pithPalette = ['#efe2c4', '#d8c59e', '#f8eedb', '#e2cfa8', '#cbb58d'].map((h) => new THREE.Color(h));
  private readonly arilPalette = ['#a8071f', '#c4122f', '#8c0517', '#d92845', '#98091b', '#bd1b39'].map(
    (h) => new THREE.Color(h),
  );
  private readonly crownPalette = ['#7a1520', '#9c5a3b', '#5b0c15', '#b26a47', '#8d2c26'].map((h) => new THREE.Color(h));

  private w = 1;
  private h = 1;
  private baseDist = 6.4;
  private isNarrow = false;
  private reducedMotion = false;

  private raf = 0;
  private frameT = 0;
  private time = 0;
  private simTime = 0;
  private frame = 0;
  private disposed = false;
  private contextLost = false;
  private readySent = false;

  // state machine
  private stage: Stage = 'whole';
  private bloomStep = 0;
  private slicing = false;
  private busy = false;
  private exploding = false;
  private explodeBurst = false;
  private explodeT = 0;
  private disintegrating = false;
  private erode = 0;
  private swirl = 0;
  private shakeT = -1;
  private shakeCount = 0;

  private knifeActive = false;
  private knifeT = 0;
  private knifeFlags = [false, false, false];
  private knifeCutFlag = false;
  private capMode: 'closed' | 'lifting' | 'rest' = 'closed';
  private capT = 0;

  private releaseQueue: ReleaseJob[] = [];
  private delayed: DelayedEvent[] = [];

  private pulse = 0;
  private pulseVel = 0;
  private shakeAmt = 0;
  private contactFade = 1;
  private lastSplatSound = -1;

  // camera / input
  private theta = 0.22;
  private targetTheta = 0.22;
  private phi = 1.36;
  private targetPhi = 1.36;
  private zoom = 1;
  private targetZoom = 1;
  private throwTheta = 0;
  private throwPhi = 0;
  private lookY = 0.5;
  private parallaxX = 0;
  private parallaxY = 0;
  private pointerNdcX = 0;
  private pointerNdcY = 0;
  private pointerInCanvas = false;
  private readonly pointerWorld = new THREE.Vector3(99, 99, 99);
  private pointers = new Map<number, { x: number; y: number }>();
  private dragging = false;
  private moved = false;
  private downX = 0;
  private downY = 0;
  private downTime = 0;
  private lastX = 0;
  private lastY = 0;
  private lastT = 0;
  private dragVX = 0;
  private dragVY = 0;
  private pinchStartDist = 1;
  private pinchStartZoom = 1;
  private interacted = false;
  private autoRotate = 1;

  constructor(container: HTMLElement, opts: EngineOptions) {
    this.container = container;
    this.opts = opts;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.mq.matches;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.coarsePointer = coarse;
    const cores = navigator.hardwareConcurrency ?? 8;
    this.lowPower = coarse || window.innerWidth < 820 || cores <= 4;
    this.arilTarget = this.lowPower ? (window.innerWidth < 600 ? 384 : 468) : 560;
    this.particleCap = this.lowPower ? 14000 : 28000;
    this.dprCap = this.lowPower ? 1.5 : 2;

    this.initRenderer();
    this.initStage();
    this.bindEvents();
    this.resize();
    this.frameT = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  // ───────────────────────────── setup ─────────────────────────────

  private initRenderer() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.08, 90);
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      powerPreference: 'high-performance',
      // Stencil stays disabled: free-cut cross-section caps are real triangulated
      // geometry (meshSlicer.ts) so chunks cast true tumbling shadows with zero stencil artifacts.
      stencil: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Interactive 3D pomegranate. Drag to orbit, scroll to zoom, click the fruit to slice or peel it.');
    this.container.appendChild(canvas);
  }

  private initStage() {
    const scene = this.scene;

    this.envTex = createStudioEnvironment(this.renderer);
    scene.environment = this.envTex;
    scene.environmentIntensity = 0.92;
    // far haze matches the CSS backdrop near the horizon, so the wet floor melts into the studio instead of ending on a hard band
    scene.fog = new THREE.Fog(0x2a171b, 8.0, 12.0);

    // three-point studio rig + ruby and champagne rims
    this.keyLight = new THREE.SpotLight('#ffe9d4', 102, 30, 0.68, 0.86, 1.65);
    this.keyLight.position.set(3.8, 6.5, 4.4);
    this.keyLight.target.position.set(0, 0.55, 0);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(this.lowPower ? 1024 : 2048, this.lowPower ? 1024 : 2048);
    this.keyLight.shadow.camera.near = 1.5;
    this.keyLight.shadow.camera.far = 18;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.shadow.radius = 4;
    scene.add(this.keyLight, this.keyLight.target);

    this.rimLight = new THREE.SpotLight('#e23a52', 48, 24, 0.46, 0.92, 1.85);
    this.rimLight.position.set(-2.8, 3.7, -4.7);
    this.rimLight.target.position.set(0, 0.7, 0);
    scene.add(this.rimLight, this.rimLight.target);

    const fill = new THREE.DirectionalLight('#a9baff', 0.36);
    fill.position.set(-4.2, 2.2, 4);
    scene.add(fill);
    const kicker = new THREE.DirectionalLight('#f0cc99', 0.52);
    kicker.position.set(-3.2, 3.2, -2.5);
    scene.add(kicker);
    const hemi = new THREE.HemisphereLight('#5c2b36', '#0a0708', 0.38);
    scene.add(hemi);

    // textures & materials
    const rindTex = createRindTextures();
    const pithTex = createPithTexture();
    const pithDiskTex = createPithDiskTexture();
    const slateTex = createSlateTextures();
    const woodTex = createWoodTexture();
    const contactTex = createContactShadowTexture();
    this.textures.push(rindTex.map, rindTex.roughnessMap, pithTex.map, pithDiskTex, slateTex.map, slateTex.roughnessMap, woodTex, contactTex);

    this.mats = {
      rind: createRindMaterial(rindTex, this.diss),
      side: createSideMaterial(this.diss),
      pith: createPithMaterial(pithTex, this.diss),
      membrane: createMembraneMaterial(pithTex, this.diss),
      cut: createCutMaterial(pithTex, this.diss),
      crown: createCrownMaterial(this.diss),
      pithDisk: createPithDiskMaterial(pithDiskTex, this.diss),
      arilOuter: createArilOuterMaterial(this.diss),
      arilSeed: createArilSeedMaterial(this.diss),
    };
    this.disposables.push(
      this.mats.rind, this.mats.side, this.mats.pith, this.mats.membrane, this.mats.cut,
      this.mats.crown, this.mats.pithDisk, this.mats.arilOuter, this.mats.arilSeed,
    );

    // hero fruit
    this.fruitGroup = new THREE.Group();
    this.fruitGroup.position.set(0, FRUIT_Y, 0);
    scene.add(this.fruitGroup);

    const baseGeo = buildBaseGeometry();
    this.baseMesh = new THREE.Mesh(baseGeo, [this.mats.rind, this.mats.pith, this.mats.cut, this.mats.rind, this.mats.pith]);
    this.baseMesh.castShadow = true;
    this.baseMesh.receiveShadow = true;
    this.fruitGroup.add(this.baseMesh);
    this.disposables.push(baseGeo);

    const petalMats = [this.mats.rind, this.mats.pith, this.mats.cut, this.mats.pith, this.mats.side, this.mats.side];
    for (let k = 0; k < 6; k++) {
      const build: PetalBuild = buildPetalGeometry(k);
      const pivot = new THREE.Group();
      pivot.position.copy(build.hinge);
      this.fruitGroup.add(pivot);
      const mesh = new THREE.Mesh(build.geometry, petalMats);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      pivot.add(mesh);
      const septaGeo = buildSeptaGeometry(k);
      const septa = new THREE.Mesh(septaGeo, this.mats.membrane);
      septa.castShadow = false;
      pivot.add(septa);
      this.disposables.push(build.geometry, septaGeo);
      this.petals.push({
        index: k,
        pivot,
        mesh,
        septa,
        basePos: build.hinge.clone(),
        axis: build.axis.clone(),
        centerAngle: build.centerAngle,
        angle: 0,
        vel: 0,
        target: 0,
        pending: null,
        delay: 0,
      });
    }

    // sliced cap + crown
    this.capGroup = new THREE.Group();
    this.capGroup.position.set(0, CUT_Y, 0);
    this.fruitGroup.add(this.capGroup);
    const capGeo = buildCapGeometry();
    this.capMesh = new THREE.Mesh(capGeo, [this.mats.rind, this.mats.pithDisk, this.mats.rind, this.mats.rind]);
    this.capMesh.castShadow = true;
    this.capMesh.receiveShadow = true;
    this.capGroup.add(this.capMesh);
    const crownGeo = buildCrownGeometry();
    this.crownMesh = new THREE.Mesh(crownGeo, this.mats.crown);
    this.crownMesh.castShadow = true;
    this.capGroup.add(this.crownMesh);
    this.disposables.push(capGeo, crownGeo);

    // arils (dual instanced layers)
    const layout = createArilLayout(this.arilTarget);
    this.arilCount = layout.length;
    const arilGeo = createArilGeometry();
    this.arilOuter = new THREE.InstancedMesh(arilGeo, this.mats.arilOuter, this.arilCount);
    this.arilInner = new THREE.InstancedMesh(arilGeo, this.mats.arilSeed, this.arilCount);
    this.arilOuter.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arilInner.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arilOuter.frustumCulled = false;
    this.arilInner.frustumCulled = false;
    this.arilOuter.renderOrder = 5;
    this.arilInner.renderOrder = 4;
    this.arilOuter.castShadow = false;
    this.arilInner.castShadow = false;
    scene.add(this.arilOuter, this.arilInner);
    this.disposables.push(arilGeo);

    this.arilState = new Uint8Array(this.arilCount);
    this.arilBounce = new Uint8Array(this.arilCount);
    this.arilIntact = new Uint8Array(this.arilCount);
    this.arilCrushT = new Float32Array(this.arilCount);
    this.arilRestT = new Float32Array(this.arilCount);
    this.arilChunk = new Int16Array(this.arilCount);
    this.arilChunk.fill(-1);
    const seedCol = new THREE.Color();
    for (let i = 0; i < this.arilCount; i++) {
      const seed = layout[i];
      this.arilBase.push(seed.position.clone());
      this.arilBaseQuat.push(seed.quat.clone());
      this.arilDynQuat.push(seed.quat.clone());
      this.arilScale.push(seed.scale.clone());
      this.arilPos.push(new THREE.Vector3(seed.position.x, seed.position.y + FRUIT_Y, seed.position.z));
      this.arilVel.push(new THREE.Vector3());
      this.arilAngVel.push(new THREE.Vector3());
      this.arilChunkLocalPos.push(seed.position.clone());
      this.arilChunkLocalQuat.push(seed.quat.clone());
      this.arilOuter.setColorAt(i, seed.color);
      seedCol.setHSL(0.02 + this.rng() * 0.025, 0.42 + this.rng() * 0.2, 0.72 + this.rng() * 0.15, THREE.SRGBColorSpace);
      this.arilInner.setColorAt(i, seedCol);
    }
    if (this.arilOuter.instanceColor) this.arilOuter.instanceColor.needsUpdate = true;
    if (this.arilInner.instanceColor) this.arilInner.instanceColor.needsUpdate = true;

    // Shared material palette indexed by SLICE_MAT_* for arbitrary-plane sliced chunks
    this.sliceMats = [
      this.mats.rind,
      this.mats.pith,
      this.mats.cut,
      this.mats.side,
      this.mats.membrane,
      this.mats.crown,
      this.mats.pithDisk,
    ];
    this.seedPicker = new SeedPicker(scene, arilGeo);
    this.updateArilMatrices(0);

    // explosion debris: small rind-and-pith shards
    this.initShards();

    // knife + free-motion controller
    const knife = buildKnife(woodTex);
    this.knifeGroup = knife.group;
    scene.add(this.knifeGroup);
    this.freeKnife = new FreeKnifeController(scene, this.knifeGroup);
    this.disposables.push(knife.handleTex);
    this.knifeGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        const mat = mesh.material as THREE.Material;
        if (!this.disposables.includes(mat)) this.disposables.push(mat);
      }
    });

    // floor, juice decals, background, particles, droplets, post
    this.floor = new FloorStage(scene, slateTex, contactTex, { lowPower: this.lowPower });
    this.lattice = new BackgroundLattice(scene, this.reducedMotion);
    this.nebula = new ParticleNebula(scene, this.particleCap);
    this.droplets = new Droplets(scene, this.lowPower ? 240 : 380);
    this.post = new PostFX(this.renderer, scene, this.camera, 1280, 720, this.lowPower);

    // petal simulation buffers
    for (let k = 0; k < 6; k++) {
      this.petalSimPos.push(new THREE.Vector3());
      this.petalSimVel.push(new THREE.Vector3());
      this.petalSimQuat.push(new THREE.Quaternion());
      this.petalSimAxis.push(new THREE.Vector3());
      this.petalSimSpin.push(0);
      this.petalSimSettled.push(true);
    }
  }

  private initShards() {
    this.shardCount = this.lowPower ? 54 : 92;
    // triangular prism with a rind side and a creamy torn pith face
    const positions: number[] = [];
    const colors: number[] = [];
    const A = [-0.5, -0.32, 0.16], B = [0.52, -0.26, 0.1], Cc = [0.08, 0.48, -0.08];
    const D = [-0.42, -0.28, -0.22], E = [0.44, -0.24, -0.2], F = [0.06, 0.42, -0.34];
    const rind: [number, number, number] = [0.62, 0.13, 0.17];
    const rind2: [number, number, number] = [0.46, 0.09, 0.13];
    const pith: [number, number, number] = [0.95, 0.88, 0.72];
    const pushTri = (a: number[], b: number[], c: number[], col: [number, number, number]) => {
      positions.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) colors.push(col[0], col[1], col[2]);
    };
    pushTri(A, B, Cc, pith); // torn pith face
    pushTri(D, F, E, pith);
    pushTri(A, D, E, rind); pushTri(A, E, B, rind); // bottom
    pushTri(A, Cc, F, rind2); pushTri(A, F, D, rind2);
    pushTri(B, E, F, rind); pushTri(B, F, Cc, rind);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.04,
      envMapIntensity: 0.9,
      side: THREE.DoubleSide,
    });
    this.shardMesh = new THREE.InstancedMesh(geo, mat, this.shardCount);
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardMesh.frustumCulled = false;
    this.shardMesh.castShadow = false;
    this.shardMesh.renderOrder = 2;
    this.scene.add(this.shardMesh);
    this.disposables.push(geo, mat);
    this.shardBounce = new Uint8Array(this.shardCount);
    const col = new THREE.Color();
    for (let i = 0; i < this.shardCount; i++) {
      this.shardBase.push(new THREE.Vector3());
      this.shardPos.push(new THREE.Vector3(0, -99, 0));
      this.shardVel.push(new THREE.Vector3());
      this.shardQuat.push(new THREE.Quaternion());
      this.shardAxis.push(new THREE.Vector3(1, 0, 0));
      this.shardSpin.push(0);
      this.shardScale.push(0.12 + this.rng() * 0.13);
      this.shardLife.push(0);
      const pal = this.rindPalette[Math.floor(this.rng() * this.rindPalette.length)];
      col.copy(pal).offsetHSL((this.rng() - 0.5) * 0.02, 0, (this.rng() - 0.5) * 0.12);
      this.shardMesh.setColorAt(i, col);
      _m4.compose(_v.set(0, -99, 0), _q.identity(), _s.set(0, 0, 0));
      this.shardMesh.setMatrixAt(i, _m4);
    }
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
    this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  // ───────────────────────────── events ─────────────────────────────

  private bindEvents() {
    const c = this.renderer.domElement;
    c.addEventListener('pointerdown', this.onPointerDown);
    c.addEventListener('pointermove', this.onPointerMove);
    c.addEventListener('pointerup', this.onPointerUp);
    c.addEventListener('pointercancel', this.onPointerUp);
    c.addEventListener('pointerleave', this.onPointerLeave);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', this.onContextMenu);
    c.addEventListener('webglcontextlost', this.onCtxLost);
    window.addEventListener('resize', this.onResize);
    this.mq.addEventListener('change', this.onMqChange);
  }

  private unbindEvents() {
    const c = this.renderer.domElement;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('contextmenu', this.onContextMenu);
    c.removeEventListener('webglcontextlost', this.onCtxLost);
    window.removeEventListener('resize', this.onResize);
    this.mq.removeEventListener('change', this.onMqChange);
  }

  private onResize = () => this.resize();
  private onContextMenu = (e: Event) => e.preventDefault();
  private onCtxLost = (e: Event) => {
    e.preventDefault();
    if (this.disposed) return;
    this.contextLost = true;
    cancelAnimationFrame(this.raf);
    this.opts.onContextLost();
  };
  private onMqChange = (e: MediaQueryListEvent) => {
    this.reducedMotion = e.matches;
    if (this.reducedMotion) this.autoRotate = 0;
    this.emitState();
  };

  private getUnwarpedNdc(nx: number, ny: number, out = _unwarped): THREE.Vector2 {
    return this.post ? this.post.unwarpNdc(nx, ny, out) : out.set(nx, ny);
  }

  private getSeedPickerCallbacks(): SeedPickerCallbacks {
    return {
      getArilCount: () => this.arilCount,
      isArilPickable: (i: number) => {
        if (this.exploding || this.stage === 'exploded' || this.disintegrating || this.erode > 0.001) return false;
        const st = this.arilState[i];
        if (st === AR_FALL || st === AR_REST || st === AR_GRABBED) return true;
        if (st === AR_IN) {
          // Allow plucking exposed seeds when sliced/bloomed/empty or bound to a free-cut chunk
          return this.stage !== 'whole' || this.customSliced || this.arilChunk[i] >= 0;
        }
        return false;
      },
      getArilWorldTransform: (i: number, pos: THREE.Vector3, quat: THREE.Quaternion, scale: THREE.Vector3) => {
        const st = this.arilState[i];
        if (st === AR_GRABBED) {
          pos.copy(this.seedPicker.heldPos);
          quat.copy(this.seedPicker.heldTiltQuat);
          scale.copy(this.arilScale[i]);
          return;
        }
        if (st === AR_IN) {
          const cid = this.arilChunk[i];
          if (cid >= 0) {
            const chunk = this.chunks.find((c) => c.id === cid);
            if (chunk) {
              pos.copy(this.arilChunkLocalPos[i]).applyQuaternion(chunk.quat).add(chunk.pos);
              quat.copy(chunk.quat).multiply(this.arilChunkLocalQuat[i]);
              scale.copy(this.arilScale[i]);
              return;
            }
          }
          const bob = this.fruitGroup.position.y - FRUIT_Y;
          pos.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y + bob, this.arilBase[i].z);
          quat.copy(this.arilBaseQuat[i]);
          scale.copy(this.arilScale[i]);
          return;
        }
        pos.copy(this.arilPos[i]);
        quat.copy(this.arilDynQuat[i]);
        scale.copy(this.arilScale[i]);
      },
      onGrabStart: (i: number, pos: THREE.Vector3) => {
        this.sound.ensure();
        this.sound.pick();
        this.markInteracted();
        this.arilChunk[i] = -1;
        this.arilState[i] = AR_GRABBED;
        this.arilPos[i].copy(pos);
        this.arilVel[i].set(0, 0, 0);
        this.seedsPicked++;
        this.updateCursor();
        this.emitState();
      },
      onGrabRelease: (i: number, pos: THREE.Vector3, vel: THREE.Vector3) => {
        this.sound.ensure();
        const speed = vel.length();
        this.sound.release(speed / 4.5);
        this.arilState[i] = AR_FALL;
        this.arilPos[i].copy(pos);
        this.arilVel[i].copy(vel);
        this.arilAngVel[i].set(
          (this.rng() - 0.5) * 6 + vel.z * 1.4,
          (this.rng() - 0.5) * 6,
          (this.rng() - 0.5) * 6 - vel.x * 1.4,
        );
        // Hard downward flings crush on impact for extra tactile payoff!
        const hardFling = speed > 4.2 || vel.y < -2.6;
        this.arilIntact[i] = hardFling ? 0 : 1;
        this.arilBounce[i] = hardFling ? 0 : 1;
        this.arilRestT[i] = 0;
        this.arilCrushT[i] = 0;
        this.shiftGrabbing = false;
        this.updateCursor();
        this.emitState();
      },
      onHoverChange: () => {
        this.updateCursor();
      },
    };
  }

  private getFreeKnifeCallbacks(): FreeKnifeCallbacks {
    return {
      getCutTargets: () => {
        if (this.exploding || this.stage === 'exploded' || this.disintegrating || this.erode > 0.001) return [];
        if (this.customSliced) return this.chunks.map((c) => c.mesh);
        const list: THREE.Object3D[] = [this.baseMesh];
        for (const p of this.petals) list.push(p.mesh);
        if (this.capMode === 'closed') {
          list.push(this.capMesh, this.crownMesh);
        }
        return list;
      },
      getFruitCenter: (out: THREE.Vector3) => {
        if (this.customSliced && this.chunks.length > 0) {
          const anchor = this.chunks.find((c) => c.anchored) ?? this.chunks[0];
          return out.copy(anchor.pos).add(anchor.localCenter.clone().applyQuaternion(anchor.quat));
        }
        return out.set(0, this.fruitGroup.position.y + 0.05, 0);
      },
      onContactRind: (worldPt: THREE.Vector3, speed: number) => {
        this.shakeAmt = Math.max(this.shakeAmt, 0.014 + speed * 0.02);
        this.addPulse(0.012 + speed * 0.018);
        const n = 2 + Math.floor(speed * 4);
        for (let i = 0; i < n; i++) {
          this.droplets.spawn(
            worldPt.x + (this.rng() - 0.5) * 0.14,
            worldPt.y + (this.rng() - 0.5) * 0.14,
            worldPt.z + (this.rng() - 0.5) * 0.14,
            (this.rng() - 0.5) * 1.6,
            0.3 + this.rng() * 1.1,
            (this.rng() - 0.5) * 1.6,
            3.2 + this.rng() * 4.2,
            0.32 + this.rng() * 0.34,
            this.dropletColors[Math.floor(this.rng() * this.dropletColors.length)],
          );
        }
      },
      onExecuteCut: (planePoint: THREE.Vector3, planeNormal: THREE.Vector3, swipeSpeed: number) => {
        return this.executeFreeCut(planePoint, planeNormal, swipeSpeed);
      },
      onAngleChange: () => {
        this.emitState();
      },
      onBladeSoundStart: () => {
        this.sound.ensure();
        this.sound.startBladeLoop();
      },
      onBladeSoundUpdate: (speed: number, cuttingRind: boolean) => {
        this.sound.updateBladeLoop(speed, cuttingRind);
      },
      onBladeSoundStop: () => {
        this.sound.stopBladeLoop();
      },
    };
  }

  private updateCursor() {
    const c = this.renderer.domElement;
    if (this.rightDragging || this.dragging) {
      c.style.cursor = 'grabbing';
      return;
    }
    if (this.mode === 'pick') {
      if (this.seedPicker.isHolding) c.style.cursor = 'grabbing';
      else if (this.seedPicker.hoveredIndex >= 0) c.style.cursor = 'grab';
      else c.style.cursor = 'default';
      return;
    }
    if (this.mode === 'knife') {
      c.style.cursor = 'crosshair';
      return;
    }
    c.style.cursor = 'grab';
  }

  private onPointerDown = (e: PointerEvent) => {
    this.sound.ensure();
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    const ny = clamp(-(((e.clientY - rect.top) / rect.height) * 2 - 1), -1, 1);
    this.pointerNdcX = nx;
    this.pointerNdcY = ny;
    this.pointerInCanvas = true;
    const unwarped = this.getUnwarpedNdc(nx, ny);

    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Multi-touch always orbits/zooms smoothly regardless of active mode
    if (this.pointers.size === 2) {
      if (this.seedPicker.isHolding) this.seedPicker.release(this.getSeedPickerCallbacks());
      if (this.freeKnife.swiping) {
        this.freeKnife.swiping = false;
        this.sound.stopBladeLoop();
      }
      this.dragging = false;
      this.rightDragging = false;
      this.moved = true;
      const pts = [...this.pointers.values()];
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      this.pinchStartZoom = this.targetZoom;
      this.lastX = (pts[0].x + pts[1].x) * 0.5;
      this.lastY = (pts[0].y + pts[1].y) * 0.5;
      this.lastT = performance.now();
      return;
    }

    if (this.pointers.size > 1) return;

    // Right-mouse drag orbits the camera in ANY mode (ergonomic pick/knife alignment!)
    if (e.pointerType === 'mouse' && e.button === 2) {
      this.rightDragging = true;
      this.dragging = true;
      this.moved = false;
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.downTime = performance.now();
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lastT = performance.now();
      this.dragVX = 0;
      this.dragVY = 0;
      this.throwTheta = 0;
      this.throwPhi = 0;
      this.updateCursor();
      return;
    }

    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Single-seed picking (in Pick mode, OR Shift+grab in Orbit mode)
    const allowShiftPick = this.mode === 'orbit' && e.shiftKey && (this.stage !== 'whole' || this.customSliced);
    if ((this.mode === 'pick' || allowShiftPick) && !this.exploding && this.stage !== 'exploded' && !this.disintegrating && !this.slicing && !this.busy) {
      const grabbed = this.seedPicker.tryGrab(unwarped, nx, ny, this.camera, this.arilOuter, this.getSeedPickerCallbacks(), this.coarsePointer || e.pointerType === 'touch');
      if (grabbed) {
        this.shiftGrabbing = allowShiftPick;
        this.dragging = false;
        this.moved = false;
        this.updateCursor();
        return;
      }
      // In Pick mode, clicking empty space does not drag-rotate the camera unexpectedly
      if (this.mode === 'pick') {
        this.dragging = false;
        return;
      }
    }

    // Free-motion manual knife swipe
    if (this.mode === 'knife' && !this.exploding && this.stage !== 'exploded' && !this.disintegrating && !this.slicing && !this.busy) {
      this.freeKnife.onPointerDown(unwarped, this.camera, this.getFreeKnifeCallbacks());
      this.dragging = false;
      this.markInteracted();
      return;
    }

    // Default Orbit mode
    this.dragging = true;
    this.rightDragging = false;
    this.moved = false;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.downTime = performance.now();
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.lastT = performance.now();
    this.dragVX = 0;
    this.dragVY = 0;
    this.throwTheta = 0;
    this.throwPhi = 0;
    this.updateCursor();
  };

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    const ny = clamp(-(((e.clientY - rect.top) / rect.height) * 2 - 1), -1, 1);
    this.pointerNdcX = nx;
    this.pointerNdcY = ny;
    this.pointerInCanvas = true;
    const unwarped = this.getUnwarpedNdc(nx, ny);

    const p = this.pointers.get(e.pointerId);
    if (p) {
      p.x = e.clientX;
      p.y = e.clientY;
    }

    // Two-finger pinch zoom + gentle pan orbit
    if (this.pointers.size >= 2) {
      const pts = [...this.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      this.targetZoom = clamp((this.pinchStartZoom * this.pinchStartDist) / dist, 0.46, 1.8);
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      this.targetTheta -= (midX - this.lastX) * 0.0045;
      this.targetPhi = clamp(this.targetPhi - (midY - this.lastY) * 0.0032, 0.55, 1.72);
      this.lastX = midX;
      this.lastY = midY;
      this.moved = true;
      this.markInteracted();
      return;
    }

    // Active seed drag
    if (this.seedPicker.isHolding && !this.rightDragging) {
      this.seedPicker.dragMove(unwarped, this.camera);
      this.markInteracted();
      return;
    }

    // Active knife tracking / swipe
    if (this.mode === 'knife' && !this.rightDragging) {
      this.freeKnife.onPointerMove(unwarped, this.camera, this.getFreeKnifeCallbacks());
      return;
    }

    // Seed hover feedback
    if ((this.mode === 'pick' || (this.mode === 'orbit' && e.shiftKey)) && !this.dragging) {
      this.seedPicker.onHover(unwarped, nx, ny, this.camera, this.arilOuter, this.getSeedPickerCallbacks(), this.coarsePointer, true);
      return;
    }

    if (!p || !this.dragging) return;

    const now = performance.now();
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    const dtms = Math.max(4, now - this.lastT);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.lastT = now;

    if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 6) this.moved = true;
    if (this.moved) this.markInteracted();

    this.targetTheta -= dx * 0.0058;
    this.targetPhi = clamp(this.targetPhi - dy * 0.004, 0.55, 1.72);
    this.dragVX = lerp(this.dragVX, (dx / dtms) * 1000, 0.45);
    this.dragVY = lerp(this.dragVY, (dy / dtms) * 1000, 0.45);
    const speed = Math.hypot(dx, dy) / dtms;
    if (speed > 0.55) this.addPulse(clamp((speed - 0.55) * 0.022, 0, 0.12));
  };

  private onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (this.pointers.size === 1) {
      const rest = [...this.pointers.values()][0];
      this.dragging = true;
      this.moved = true;
      this.lastX = rest.x;
      this.lastY = rest.y;
      this.lastT = performance.now();
      this.dragVX = 0;
      this.dragVY = 0;
      this.throwTheta = 0;
      this.throwPhi = 0;
      return;
    }
    if (this.pointers.size > 0) return;

    if (this.seedPicker.isHolding && !this.rightDragging) {
      this.seedPicker.release(this.getSeedPickerCallbacks());
      this.updateCursor();
      return;
    }

    if (this.mode === 'knife' && this.freeKnife.swiping && !this.rightDragging) {
      this.freeKnife.onPointerUp(this.camera, this.getFreeKnifeCallbacks());
      this.updateCursor();
      return;
    }

    const wasRight = this.rightDragging;
    const wasDragging = this.dragging;
    const didMove = this.moved;
    const dur = performance.now() - this.downTime;
    this.dragging = false;
    this.rightDragging = false;
    this.updateCursor();
    if (wasDragging && didMove) {
      this.throwTheta = clamp(-this.dragVX * 0.0058 * 0.16, -2.4, 2.4);
      this.throwPhi = clamp(-this.dragVY * 0.004 * 0.14, -0.9, 0.9);
      return;
    }
    if (!wasRight && this.mode === 'orbit' && wasDragging && !didMove && dur < 520) this.handleCanvasClick(e);
  };

  private onPointerLeave = () => {
    if (this.pointers.size === 0) {
      this.pointerInCanvas = false;
      this.seedPicker.onHover(_unwarped, 0, 0, this.camera, this.arilOuter, this.getSeedPickerCallbacks(), this.coarsePointer, false);
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.markInteracted();
    // While holding a seed, wheel nudges it closer/farther in 3D space
    if (this.seedPicker.isHolding) {
      const unwarped = this.getUnwarpedNdc(this.pointerNdcX, this.pointerNdcY);
      this.seedPicker.nudgeDepth(e.deltaY * -0.0032, unwarped, this.camera);
      return;
    }
    // In Free Knife mode, wheel rotates blade angle smoothly through 360°
    if (this.mode === 'knife' && !e.ctrlKey) {
      this.freeKnife.rotateAngle(clamp(e.deltaY * 0.14, -22, 22), this.getFreeKnifeCallbacks());
      return;
    }
    this.targetZoom = clamp(this.targetZoom * Math.exp(e.deltaY * 0.0011), 0.46, 1.8);
    if (Math.abs(e.deltaY) > 20) this.addPulse(0.012);
  };

  private handleCanvasClick(e: PointerEvent) {
    if (this.exploding || this.stage === 'exploded' || this.slicing || this.busy) return;
    if (this.disintegrating || this.erode > 0.001 || this.swirl > 0.001) return;
    if (this.customSliced) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    const unwarped = this.getUnwarpedNdc(nx, ny);
    _ray.setFromCamera(unwarped, this.camera);
    const targets: THREE.Object3D[] = [this.baseMesh, this.capMesh, this.crownMesh];
    for (const p of this.petals) targets.push(p.mesh);
    if (this.stage !== 'whole') targets.push(this.arilOuter);
    const hits = _ray.intersectObjects(targets, false);
    if (hits.length === 0) return;
    this.markInteracted();
    this.sound.ensure();
    this.sliceOrPeel();
  }

  private markInteracted() {
    if (this.interacted) return;
    this.interacted = true;
    this.opts.onFirstInteraction();
  }

  // ───────────────────────────── public API ─────────────────────────────

  setMode(mode: InteractionMode) {
    this.sound.ensure();
    if (this.mode === mode) return;
    if (this.seedPicker.isHolding) this.seedPicker.release(this.getSeedPickerCallbacks());
    if (this.mode === 'knife') {
      this.freeKnife.deactivate(this.getFreeKnifeCallbacks());
    }
    this.mode = mode;
    this.markInteracted();
    this.sound.ui();
    if (mode === 'knife' && !this.exploding && this.stage !== 'exploded' && !this.disintegrating) {
      this.freeKnife.activate(this.camera, this.getActiveFruitCenter(_v));
    }
    this.updateCursor();
    this.emitState();
  }

  getMode(): InteractionMode {
    return this.mode;
  }

  isHoldingSeed(): boolean {
    return this.seedPicker.isHolding;
  }

  rotateKnifeAngle(deltaDeg: number) {
    if (this.mode !== 'knife') return;
    this.freeKnife.rotateAngle(deltaDeg, this.getFreeKnifeCallbacks());
  }

  setKnifeAngleDeg(deg: number) {
    this.freeKnife.setAngleDeg(deg, this.getFreeKnifeCallbacks());
  }

  nudgeSeedDepth(delta: number) {
    if (!this.seedPicker.isHolding) return;
    const unwarped = this.getUnwarpedNdc(this.pointerNdcX, this.pointerNdcY);
    this.seedPicker.nudgeDepth(delta, unwarped, this.camera);
  }

  private getActiveFruitCenter(out: THREE.Vector3) {
    if (this.customSliced && this.chunks.length > 0) {
      const anchor = this.chunks.find((c) => c.anchored) ?? this.chunks[0];
      return out.copy(anchor.pos).add(anchor.localCenter.clone().applyQuaternion(anchor.quat));
    }
    return out.set(0, this.fruitGroup.position.y + 0.05, 0);
  }

  sliceOrPeel() {
    this.sound.ensure();
    if (this.disintegrating || this.erode > 0.001 || this.swirl > 0.001) return;
    if (this.exploding || this.stage === 'exploded' || this.slicing || this.busy) return;
    if (this.customSliced) {
      // Gently shake all remaining bound seeds out of free-cut chunks
      this.startShake();
      return;
    }
    this.markInteracted();
    this.sound.ui();
    if (this.stage === 'whole') {
      this.startSlice();
    } else if (this.stage === 'sliced') {
      this.startPeel(1);
    } else if (this.stage === 'bloom') {
      this.startPeel(Math.min(3, this.bloomStep + 1));
    } else if (this.stage === 'empty') {
      this.startShake();
    }
  }

  toggleSound() {
    this.sound.ensure();
    this.sound.toggle();
    this.emitState();
    return !this.sound.isMuted;
  }

  explode() {
    this.sound.ensure();
    if (this.exploding || this.stage === 'exploded' || this.slicing || this.busy) return;
    if (this.disintegrating || this.erode > 0.001 || this.swirl > 0.001) return;
    this.markInteracted();
    if (this.seedPicker.isHolding) this.seedPicker.release(this.getSeedPickerCallbacks());
    if (this.mode === 'knife') this.freeKnife.deactivate(this.getFreeKnifeCallbacks());
    this.busy = true;
    this.exploding = true;
    this.explodeBurst = false;
    this.explodeT = 0;
    this.shakeT = -1;
    this.releaseQueue.length = 0;
    this.delayed.length = 0;
    this.autoRotate = 0;
    this.lattice.pulse(1.1);
    this.lattice.scatterBurst(0.35);
    this.sound.snap();
    this.emitState();
  }

  setDisintegrate(on: boolean) {
    this.sound.ensure();
    if (this.exploding || this.stage === 'exploded' || this.busy || this.slicing) return;
    if (on === this.disintegrating) return;
    this.markInteracted();
    this.autoRotate = 0;
    if (on) {
      if (this.erode > 0.001 || this.swirl > 0.001) return;
      if (this.seedPicker.isHolding) this.seedPicker.release(this.getSeedPickerCallbacks());
      if (this.mode === 'knife') this.freeKnife.deactivate(this.getFreeKnifeCallbacks());
      this.shakeT = -1;
      this.releaseQueue.length = 0;
      this.delayed.length = 0;
      if (!this.customSliced) {
        this.fruitGroup.position.set(0, FRUIT_Y, 0);
        this.fruitGroup.rotation.set(0, 0, 0);
        this.fruitGroup.scale.set(1, 1, 1);
        this.forcePetalTransforms();
      }
      this.updateArilMatrices(0);
      this.scene.updateMatrixWorld(true);
      this.buildParticleSnapshot(this.particleCap);
      this.disintegrating = true;
      this.contactFade = Math.min(1, this.contactFade);
      this.setFruitShadows(false);
      this.lattice.setFlow(1);
      this.lattice.pulse(0.5);
      this.addPulse(0.16);
      this.shakeAmt = Math.max(this.shakeAmt, 0.02);
      this.sound.disintegrate(true);
      this.emitState();
    } else {
      this.disintegrating = false;
      this.setFruitShadows(true);
      this.lattice.setFlow(0);
      if (this.mode === 'knife') this.freeKnife.activate(this.camera, this.getActiveFruitCenter(_v));
      this.sound.disintegrate(false);
      this.emitState();
    }
  }

  private clearChunks() {
    for (const c of this.chunks) {
      c.mesh.removeFromParent();
      c.mesh.geometry.dispose();
    }
    this.chunks.length = 0;
    this.customSliced = false;
    this.capIncludedInChunks = false;
    this.arilChunk.fill(-1);
  }

  resetAll() {
    this.sound.ensure();
    this.sound.wipe();
    this.sound.stopBladeLoop();
    this.sound.stopSlurpLoop();
    this.seedPicker.cancel();
    this.freeKnife.deactivate(this.getFreeKnifeCallbacks());
    this.clearChunks();
    this.seedsPicked = 0;
    this.cutsMade = 0;
    this.pendingSnapshot = false;
    this.shiftGrabbing = false;
    this.slicing = false;
    this.busy = false;
    this.knifeActive = false;
    this.knifeT = 0;
    this.knifeCutFlag = false;
    this.knifeFlags = [false, false, false];
    this.knifeGroup.visible = false;
    this.exploding = false;
    this.explodeBurst = false;
    this.explodeT = 0;
    this.disintegrating = false;
    this.erode = 0;
    this.swirl = 0;
    this.diss.uErode.value = 0;
    this.nebula.update(this.time, 0, this.renderer.getPixelRatio(), _far, this.reducedMotion);
    this.lattice.setFlow(0);
    this.stage = 'whole';
    this.bloomStep = 0;
    this.shakeT = -1;
    this.shakeCount = 0;
    this.releaseQueue.length = 0;
    this.delayed.length = 0;
    this.pulse = 0;
    this.pulseVel = 0;
    this.shakeAmt = 0;
    this.contactFade = 1;
    this.throwTheta = 0;
    this.throwPhi = 0;
    this.lookY = 0.5;

    this.fruitGroup.visible = true;
    this.fruitGroup.position.set(0, FRUIT_Y, 0);
    this.fruitGroup.rotation.set(0, 0, 0);
    this.fruitGroup.scale.set(1, 1, 1);
    this.baseMesh.visible = true;
    for (const p of this.petals) {
      p.pivot.visible = true;
      p.mesh.visible = true;
      p.septa.visible = true;
    }
    this.capGroup.visible = true;
    this.setFruitShadows(true);

    for (const p of this.petals) {
      p.angle = 0;
      p.vel = 0;
      p.target = 0;
      p.pending = null;
      p.delay = 0;
      p.pivot.position.copy(p.basePos);
      p.pivot.quaternion.identity();
    }
    this.capMode = 'closed';
    this.capT = 0;
    this.capGroup.position.set(0, CUT_Y, 0);
    this.capGroup.quaternion.identity();
    this.capGroup.scale.set(1, 1, 1);

    for (let i = 0; i < this.arilCount; i++) {
      this.arilState[i] = AR_IN;
      this.arilDynQuat[i].copy(this.arilBaseQuat[i]);
      this.arilVel[i].set(0, 0, 0);
      this.arilAngVel[i].set(0, 0, 0);
      this.arilBounce[i] = 0;
      this.arilIntact[i] = 0;
      this.arilCrushT[i] = 0;
      this.arilRestT[i] = 0;
    }
    this.arilOuter.visible = true;
    this.arilInner.visible = true;
    this.updateArilMatrices(0);

    for (let j = 0; j < this.shardCount; j++) {
      this.shardLife[j] = 0;
      this.shardPos[j].set(0, -99, 0);
      _m4.compose(_v.set(0, -99, 0), _q.identity(), _s.set(0, 0, 0));
      this.shardMesh.setMatrixAt(j, _m4);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;

    this.floor.clear();
    this.floor.setContact(1, 1);
    this.droplets.clear();
    if (this.mode === 'knife') {
      this.freeKnife.activate(this.camera, this.getActiveFruitCenter(_v));
    }
    this.updateCursor();
    this.emitState();
  }

  // ───────────────────────────── actions ─────────────────────────────

  private startSlice() {
    if (this.stage !== 'whole' || this.slicing) return;
    this.slicing = true;
    this.busy = true;
    this.knifeActive = true;
    this.knifeT = 0;
    this.knifeFlags = [false, false, false];
    this.knifeCutFlag = false;
    this.releaseQueue.length = 0;
    this.knifeGroup.visible = true;
    this.sound.slice();
    this.lattice.pulse(0.35);
    this.addPulse(0.05);
    this.emitState();
  }

  private startPeel(step: number) {
    step = clamp(step, 1, 3);
    const target = BLOOM_ANGLES[step - 1];
    for (const p of this.petals) {
      // alternating petals open a touch further so the bloom reads organic, not CAD-symmetric
      p.pending = target + (p.index % 2 === 0 ? 0.025 : -0.02) * step;
      p.delay = p.index * 0.028 + (step === 1 ? 0.035 : 0);
    }
    this.bloomStep = step;
    this.stage = step >= 3 ? 'empty' : 'bloom';
    this.releaseArils(BLOOM_RELEASE[step - 1], 1.35, false);
    this.addPulse(step === 3 ? 0.18 : 0.11);
    this.shakeAmt = Math.max(this.shakeAmt, 0.035);
    this.lattice.pulse(0.55);
    this.sound.peel();
    const delay = 0.2;
    this.delayed.push({
      at: this.simTime + delay,
      fn: () => {
        this.addPulse(step === 3 ? 0.14 : 0.08);
        this.shakeAmt = Math.max(this.shakeAmt, 0.03);
        this.sound.snap();
        this.lattice.pulse(0.35);
      },
    });
    this.emitState();
  }

  private startShake() {
    if (!this.customSliced && this.stage !== 'empty') return;
    this.shakeT = 0;
    this.shakeCount++;
    const chunks = [96, 78, 999];
    this.releaseArils(chunks[Math.min(this.shakeCount - 1, 2)], 1.0, true);
    if (!this.customSliced) {
      for (const p of this.petals) {
        if (p.angle > 1.5) p.vel += Math.sin(p.index * 2.1 + this.shakeCount) * 0.5 + 0.22;
      }
    } else {
      for (const c of this.chunks) {
        if (!c.anchored && c.settled) continue;
        c.angVel.x += (this.rng() - 0.5) * 0.8;
        c.angVel.z += (this.rng() - 0.5) * 0.8;
      }
    }
    this.shakeAmt = Math.max(this.shakeAmt, 0.07);
    this.addPulse(0.17);
    this.lattice.pulse(0.6);
    this.sound.shake();
    this.emitState();
  }

  // ───────────────────────────── free arbitrary-plane slicing ─────────────────────────────

  private convertCurrentFruitToChunk(): SliceChunk {
    this.scene.updateMatrixWorld(true);
    const parts: SliceSourcePart[] = [];
    const baseMat = new THREE.Matrix4().copy(this.baseMesh.matrixWorld);
    parts.push({ geometry: this.baseMesh.geometry, matrix: baseMat, slotMap: [0, 1, 2, 0, 1] });
    for (const p of this.petals) {
      parts.push({ geometry: p.mesh.geometry, matrix: new THREE.Matrix4().copy(p.mesh.matrixWorld), slotMap: [0, 1, 2, 1, 3, 3] });
      parts.push({ geometry: p.septa.geometry, matrix: new THREE.Matrix4().copy(p.septa.matrixWorld), slotMap: [4] });
    }
    const includeCap = this.capMode === 'closed';
    if (includeCap) {
      parts.push({ geometry: this.capMesh.geometry, matrix: new THREE.Matrix4().copy(this.capMesh.matrixWorld), slotMap: [0, 6, 0, 0] });
      parts.push({ geometry: this.crownMesh.geometry, matrix: new THREE.Matrix4().copy(this.crownMesh.matrixWorld), slotMap: [5] });
    }

    const unified = mergePartsToUnified(parts);
    const chunk = this.createChunkFromGeometry(unified, new THREE.Vector3(0, 0, 0), new THREE.Quaternion(), true, 0);

    // Hide standard scripted fruit pieces
    this.baseMesh.visible = false;
    for (const p of this.petals) {
      p.pivot.visible = false;
      p.mesh.visible = false;
      p.septa.visible = false;
    }
    if (includeCap) {
      this.capGroup.visible = false;
      this.capIncludedInChunks = true;
    }
    this.releaseQueue.length = 0;

    // Bind all AR_IN arils to this unified initial chunk using their exact world positions
    const bob = this.fruitGroup.position.y - FRUIT_Y;
    for (let i = 0; i < this.arilCount; i++) {
      if (this.arilState[i] !== AR_IN) continue;
      this.arilChunk[i] = chunk.id;
      this.arilChunkLocalPos[i].set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y + bob, this.arilBase[i].z);
      this.arilChunkLocalQuat[i].copy(this.arilBaseQuat[i]);
    }
    this.chunks.push(chunk);
    this.customSliced = true;
    return chunk;
  }

  private createChunkFromGeometry(
    geo: THREE.BufferGeometry,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    anchored: boolean,
    bobPhase: number,
  ): SliceChunk {
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const box = geo.boundingBox ?? new THREE.Box3(new THREE.Vector3(-0.3, -0.3, -0.3), new THREE.Vector3(0.3, 0.3, 0.3));
    const center = new THREE.Vector3();
    box.getCenter(center);
    // Keep geometry centered around its local origin so rotation/tumbling feels physically natural
    geo.translate(-center.x, -center.y, -center.z);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.sliceMats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(pos).add(center.clone().applyQuaternion(quat));
    mesh.quaternion.copy(quat);
    this.scene.add(mesh);

    const size = new THREE.Vector3();
    geo.boundingBox!.getSize(size);
    const triCount = Math.floor((geo.getAttribute('position').count || 0) / 3);
    return {
      id: this.chunkNextId++,
      mesh,
      pos: mesh.position.clone(),
      vel: new THREE.Vector3(),
      quat: mesh.quaternion.clone(),
      angVel: new THREE.Vector3(),
      settled: anchored,
      anchored,
      halfHeight: Math.max(0.08, size.y * 0.42),
      radius: geo.boundingSphere?.radius ?? 0.5,
      localCenter: new THREE.Vector3(0, 0, 0),
      triCount,
      bobPhase,
    };
  }

  private executeFreeCut(planePoint: THREE.Vector3, planeNormal: THREE.Vector3, swipeSpeed: number): boolean {
    if (this.exploding || this.stage === 'exploded' || this.disintegrating || this.slicing || this.busy) return false;
    if (this.chunks.length >= MAX_SLICE_CHUNKS) {
      this.shakeAmt = Math.max(this.shakeAmt, 0.045);
      this.addPulse(0.06);
      this.emitState();
      return false;
    }

    const wasWhole = !this.customSliced;
    if (wasWhole) {
      this.convertCurrentFruitToChunk();
    }

    _cutPlane.setFromNormalAndCoplanarPoint(planeNormal.clone().normalize(), planePoint);

    const newChunks: SliceChunk[] = [];
    const surviving: SliceChunk[] = [];
    let didCut = false;
    let remainingBudget = MAX_SLICE_CHUNKS - this.chunks.length;
    const rng = this.rng;

    // Remember aril world positions before replacing chunks so partitioning is exact
    const arilWorld = new Map<number, { pos: THREE.Vector3; quat: THREE.Quaternion; chunkId: number }>();
    for (let i = 0; i < this.arilCount; i++) {
      if (this.arilState[i] !== AR_IN || this.arilChunk[i] < 0) continue;
      const cid = this.arilChunk[i];
      const ch = this.chunks.find((c) => c.id === cid);
      if (!ch) continue;
      const wp = this.arilChunkLocalPos[i].clone().applyQuaternion(ch.quat).add(ch.pos);
      const wq = ch.quat.clone().multiply(this.arilChunkLocalQuat[i]);
      arilWorld.set(i, { pos: wp, quat: wq, chunkId: cid });
    }

    const splitCountByChunk = new Map<number, { posChunk: SliceChunk; negChunk: SliceChunk }>();

    for (const chunk of this.chunks) {
      if (remainingBudget <= 0) {
        surviving.push(chunk);
        continue;
      }

      // Transform world cut plane into this chunk's local coordinate frame
      _m4.compose(chunk.pos, chunk.quat, _s.set(1, 1, 1));
      _m4Inv.copy(_m4).invert();
      _localPlane.copy(_cutPlane).applyMatrix4(_m4Inv);

      const sphereDist = _localPlane.distanceToPoint(new THREE.Vector3(0, 0, 0));
      if (Math.abs(sphereDist) > chunk.radius * 0.96) {
        surviving.push(chunk);
        continue;
      }

      const bundle = sliceUnifiedGeometry(chunk.mesh.geometry, _localPlane);
      if (!bundle.posGeo || !bundle.negGeo || bundle.posTriCount < 12 || bundle.negTriCount < 12) {
        bundle.posGeo?.dispose();
        bundle.negGeo?.dispose();
        surviving.push(chunk);
        continue;
      }

      didCut = true;
      remainingBudget -= 1; // 1 chunk replaced by 2 -> net +1 chunk

      // Keep the larger / lower chunk anchored on the first cut (cinematic hero view!)
      const posIsAnchored = wasWhole ? bundle.posTriCount >= bundle.negTriCount : chunk.anchored && bundle.posTriCount >= bundle.negTriCount;
      const negIsAnchored = wasWhole ? !posIsAnchored : chunk.anchored && !posIsAnchored;

      const posChunk = this.createChunkFromGeometry(bundle.posGeo, chunk.pos, chunk.quat, posIsAnchored, this.time);
      const negChunk = this.createChunkFromGeometry(bundle.negGeo, chunk.pos, chunk.quat, negIsAnchored, this.time + 1.4);

      const push = 0.08 + swipeSpeed * 0.06;
      const n = _cutPlane.normal;
      posChunk.pos.addScaledVector(n, push);
      negChunk.pos.addScaledVector(n, -push * (negIsAnchored ? 0.25 : 0.9));
      posChunk.mesh.position.copy(posChunk.pos);
      negChunk.mesh.position.copy(negChunk.pos);

      if (!posIsAnchored) {
        posChunk.settled = false;
        posChunk.vel.set(
          n.x * (0.95 + rng() * 0.55) + (rng() - 0.5) * 0.35,
          Math.max(0.65, n.y * 1.15) + 0.55 + rng() * 0.3,
          n.z * (0.95 + rng() * 0.55) + (rng() - 0.5) * 0.35,
        );
        posChunk.angVel.set((rng() - 0.5) * 2.6, (rng() - 0.5) * 1.6, (rng() - 0.5) * 2.6);
      } else {
        posChunk.settled = true;
        posChunk.vel.set(0, 0, 0);
        // Gentle appreciative tilt back to reveal the gleaming ruby interior toward the camera
        _q2.setFromAxisAngle(_v2.set(1, 0, 0).applyQuaternion(this.camera.quaternion), 0.14);
        posChunk.quat.premultiply(_q2);
        posChunk.mesh.quaternion.copy(posChunk.quat);
      }

      if (!negIsAnchored) {
        negChunk.settled = false;
        negChunk.vel.set(
          -n.x * (0.9 + rng() * 0.5) + (rng() - 0.5) * 0.35,
          Math.max(0.45, -n.y * 0.95) + 0.45 + rng() * 0.3,
          -n.z * (0.9 + rng() * 0.5) + (rng() - 0.5) * 0.35,
        );
        negChunk.angVel.set((rng() - 0.5) * 2.4, (rng() - 0.5) * 1.5, (rng() - 0.5) * 2.4);
      } else {
        negChunk.settled = true;
        negChunk.vel.set(0, 0, 0);
        _q2.setFromAxisAngle(_v2.set(1, 0, 0).applyQuaternion(this.camera.quaternion), 0.14);
        negChunk.quat.premultiply(_q2);
        negChunk.mesh.quaternion.copy(negChunk.quat);
      }

      // Compute original chunk's world-to-new-local offset cleanly
      // Recall: createChunkFromGeometry subtracted center from vertex coords AND shifted mesh.pos by +center!
      // So any world point wp belongs in the exact same spot inside posChunk/negChunk's local frame via inverse of new chunk transform.
      splitCountByChunk.set(chunk.id, { posChunk, negChunk });
      newChunks.push(posChunk, negChunk);

      // Cleanly dispose the superseded geometry
      chunk.mesh.removeFromParent();
      chunk.mesh.geometry.dispose();
    }

    if (!didCut) {
      if (wasWhole) {
        // Restore normal un-cut fruit cleanly if the swipe missed the geometry
        this.clearChunks();
        this.baseMesh.visible = true;
        for (const p of this.petals) {
          p.pivot.visible = true;
          p.mesh.visible = true;
          p.septa.visible = true;
        }
        this.capGroup.visible = true;
        this.arilChunk.fill(-1);
      }
      return false;
    }

    this.chunks = [...surviving, ...newChunks];

    // Partition arils by signed distance from cut plane
    const sliceBand = 0.08;
    const _invPosQ = new THREE.Quaternion();
    const _invNegQ = new THREE.Quaternion();
    let poppedCount = 0;

    for (const [i, entry] of arilWorld.entries()) {
      const split = splitCountByChunk.get(entry.chunkId);
      if (!split) continue;
      const d = _cutPlane.distanceToPoint(entry.pos);
      if (Math.abs(d) < sliceBand) {
        // Pop seeds along the fresh cut seam straight into free fall with juicy spin!
        this.arilChunk[i] = -1;
        this.arilState[i] = AR_FALL;
        this.arilPos[i].copy(entry.pos);
        this.arilDynQuat[i].copy(entry.quat);
        const side = d >= 0 ? 1 : -1;
        this.arilVel[i].set(
          _cutPlane.normal.x * side * (0.45 + rng() * 0.9) + (rng() - 0.5) * 1.1,
          0.4 + rng() * 1.1,
          _cutPlane.normal.z * side * (0.45 + rng() * 0.9) + (rng() - 0.5) * 1.1,
        );
        this.arilAngVel[i].set((rng() - 0.5) * 9, (rng() - 0.5) * 9, (rng() - 0.5) * 9);
        this.arilIntact[i] = rng() < 0.25 ? 1 : 0;
        this.arilBounce[i] = rng() < 0.4 ? 1 : 0;
        this.arilRestT[i] = 0;
        this.arilCrushT[i] = 0;
        poppedCount++;
      } else if (d > 0) {
        const ch = split.posChunk;
        _invPosQ.copy(ch.quat).invert();
        this.arilChunk[i] = ch.id;
        this.arilChunkLocalPos[i].copy(entry.pos).sub(ch.pos).applyQuaternion(_invPosQ);
        this.arilChunkLocalQuat[i].copy(_invPosQ).multiply(entry.quat);
      } else {
        const ch = split.negChunk;
        _invNegQ.copy(ch.quat).invert();
        this.arilChunk[i] = ch.id;
        this.arilChunkLocalPos[i].copy(entry.pos).sub(ch.pos).applyQuaternion(_invNegQ);
        this.arilChunkLocalQuat[i].copy(_invNegQ).multiply(entry.quat);
      }
    }

    // Visual & audio celebration!
    this.cutsMade++;
    if (this.stage === 'whole') this.stage = 'sliced';
    this.addPulse(0.22 + swipeSpeed * 0.14);
    this.shakeAmt = Math.max(this.shakeAmt, 0.085);
    this.lattice.pulse(0.92);
    this.sound.cutComplete();
    if (poppedCount > 0) this.sound.drop(0.9);

    for (let j = 0; j < 26; j++) {
      this.droplets.spawn(
        planePoint.x + (rng() - 0.5) * 1.1,
        planePoint.y + (rng() - 0.5) * 0.7,
        planePoint.z + (rng() - 0.5) * 0.9,
        (rng() - 0.5) * 2.2 + _cutPlane.normal.x * (rng() - 0.5) * 1.4,
        0.4 + rng() * 1.9,
        (rng() - 0.5) * 2.2 + _cutPlane.normal.z * (rng() - 0.5) * 1.4,
        3.8 + rng() * 5.2,
        0.4 + rng() * 0.45,
        this.dropletColors[Math.floor(rng() * this.dropletColors.length)],
      );
    }
    this.floor.addSplat(planePoint.x + (rng() - 0.5) * 0.4, planePoint.z + 0.25, 0.14 + rng() * 0.08, 349, Math.floor(rng() * 1e9));
    this.floor.addSplat(planePoint.x - 0.35 + (rng() - 0.5) * 0.3, planePoint.z - 0.15, 0.11 + rng() * 0.06, 352, Math.floor(rng() * 1e9));

    this.emitState();
    return true;
  }

  private updateChunks(dt: number) {
    if (!this.customSliced || this.chunks.length === 0) return;
    const bobAmp = this.reducedMotion ? 0.35 : 1;
    for (const c of this.chunks) {
      if (c.anchored) {
        const dy = Math.sin(this.time * 0.9 + c.bobPhase) * 0.025 * bobAmp;
        c.mesh.position.set(c.pos.x, c.pos.y + dy, c.pos.z);
        c.mesh.quaternion.copy(c.quat);
        continue;
      }
      if (c.settled) {
        c.mesh.position.copy(c.pos);
        c.mesh.quaternion.copy(c.quat);
        continue;
      }
      c.vel.y -= 7.4 * dt;
      c.pos.addScaledVector(c.vel, dt);
      const angLen = c.angVel.length();
      if (angLen > 0.001) {
        _q2.setFromAxisAngle(_v2.copy(c.angVel).multiplyScalar(1 / angLen), angLen * dt);
        c.quat.premultiply(_q2);
      }
      const floorY = FLOOR_Y + c.halfHeight;
      if (c.pos.y < floorY && c.vel.y < 0) {
        c.pos.y = floorY;
        if (Math.abs(c.vel.y) > 0.9) {
          c.vel.y *= -0.28;
          c.vel.x *= 0.56;
          c.vel.z *= 0.56;
          c.angVel.multiplyScalar(0.5);
          this.sound.drop(0.45);
          this.floor.addSplat(c.pos.x, c.pos.z, 0.13 + this.rng() * 0.08, 349, Math.floor(this.rng() * 1e9));
        } else {
          c.vel.set(0, 0, 0);
          c.angVel.set(0, 0, 0);
          c.settled = true;
        }
      }
      c.mesh.position.copy(c.pos);
      c.mesh.quaternion.copy(c.quat);
    }
  }

  private releaseArils(count: number, staggerMax: number, boost: boolean) {
    const inFruit: number[] = [];
    for (let i = 0; i < this.arilCount; i++) if (this.arilState[i] === AR_IN) inFruit.push(i);
    if (inFruit.length === 0) return;
    for (let i = inFruit.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [inFruit[i], inFruit[j]] = [inFruit[j], inFruit[i]];
    }
    const n = Math.min(count, inFruit.length);
    for (let j = 0; j < n; j++) {
      const idx = inFruit[j];
      const a = sectorCenter(Math.floor(this.rng() * 6)) + (this.rng() - 0.5) * 0.9;
      const out = 0.42 + this.rng() * 0.65 + (boost ? 0.35 : 0);
      const tang = (this.rng() - 0.5) * 0.6;
      const vx = Math.cos(a) * out - Math.sin(a) * tang;
      const vz = Math.sin(a) * out + Math.cos(a) * tang;
      const vy = 0.12 + this.rng() * 0.32 + (boost ? this.rng() * 0.35 : 0);
      const delay = this.rng() * staggerMax + (this.rng() < 0.25 ? this.rng() * 0.25 : 0);
      this.releaseQueue.push({ i: idx, at: this.simTime + delay, vx, vy, vz });
    }
  }

  private releaseTopArils(count: number, staggerMax: number) {
    const cands: number[] = [];
    for (let i = 0; i < this.arilCount; i++) {
      if (this.arilState[i] === AR_IN && this.arilBase[i].y > CUT_Y - 0.105) cands.push(i);
    }
    cands.sort((a, b) => this.arilBase[b].y - this.arilBase[a].y);
    const n = Math.min(count, cands.length);
    for (let j = 0; j < n; j++) {
      const idx = cands[j];
      const a = sectorCenter(Math.floor(this.rng() * 6)) + (this.rng() - 0.5) * 1.1;
      const out = 0.2 + this.rng() * 0.5;
      this.releaseQueue.push({
        i: idx,
        at: this.simTime + this.rng() * staggerMax,
        vx: Math.cos(a) * out,
        vy: 0.25 + this.rng() * 0.45,
        vz: Math.sin(a) * out,
      });
    }
  }

  private onCutComplete() {
    this.capMode = 'lifting';
    this.capT = 0;
    this.stage = 'sliced';
    this.releaseTopArils(9, 0.35);
    this.addPulse(0.24);
    this.shakeAmt = Math.max(this.shakeAmt, 0.085);
    this.lattice.pulse(1);
    this.sound.snap();
    this.sound.drop(1);
    const cutY = FRUIT_Y + CUT_Y;
    for (let i = 0; i < 16; i++) {
      const x = (this.rng() - 0.5) * 1.9;
      this.droplets.spawn(
        x, cutY + 0.04, 0.4 + this.rng() * 0.45,
        (this.rng() - 0.5) * 1.3, 0.35 + this.rng() * 1.3, 0.3 + this.rng() * 1.5,
        4.5 + this.rng() * 5, 0.45 + this.rng() * 0.4,
        this.dropletColors[Math.floor(this.rng() * this.dropletColors.length)],
      );
    }
    this.floor.addSplat(0.58, 0.36, 0.12, 350, 31);
    this.floor.addSplat(-0.44, 0.28, 0.1, 352, 32);
    this.emitState();
  }

  // ───────────────────────────── knife & cap ─────────────────────────────

  private updateKnife(dt: number) {
    if (!this.knifeActive) return;
    this.knifeT += dt / SLICE_DURATION;
    const u = this.knifeT;
    const cutY = FRUIT_Y + CUT_Y;
    const g = this.knifeGroup;
    g.visible = true;
    let x = 0, y = 0, z = 0, rz = 0, ry = Math.PI, rx = 0.1;

    if (u < 0.2) {
      const t = u / 0.2, e = easeOutCubic(t);
      x = lerp(4.9, 2.46, e);
      y = lerp(cutY + 1.4, cutY + 0.3, e);
      z = lerp(1.8, 0.32, e);
      rz = lerp(0.62, 0.26, e);
      ry = Math.PI - 0.17;
    } else if (u < 0.3) {
      const t = (u - 0.2) / 0.1, e = easeInOut(t);
      x = lerp(2.46, 2.36, e);
      y = lerp(cutY + 0.3, cutY + 0.07, e);
      z = lerp(0.32, 0.11, e);
      rz = lerp(0.26, 0.12, e);
      ry = Math.PI - 0.07;
    } else if (u < 0.72) {
      const t = (u - 0.3) / 0.42;
      const q = t + 0.07 * Math.sin(2 * Math.PI * t);
      x = lerp(2.36, -0.12, q);
      const press = smoothstep(0, 0.3, t);
      y = cutY + 0.07 - 0.088 * press + 0.011 * Math.sin(t * 42) * (1 - 0.35 * t);
      z = 0.11;
      rz = 0.115 + Math.sin(t * 25) * 0.024 * (1 - 0.4 * t);
      ry = Math.PI - 0.07;
      const marks = [0.135, 0.5, 0.88];
      for (let i = 0; i < 3; i++) {
        if (!this.knifeFlags[i] && t >= marks[i]) {
          this.knifeFlags[i] = true;
          this.knifeImpact(i, t);
        }
      }
      if (u >= 0.695 && !this.knifeCutFlag) {
        this.knifeCutFlag = true;
        this.onCutComplete();
      }
    } else {
      const t = Math.min(1, (u - 0.72) / 0.28), e = easeInCubic(t);
      x = lerp(-0.12, -5.2, e);
      y = lerp(cutY - 0.018, cutY + 0.65, e);
      z = lerp(0.11, 1.7, e);
      rz = 0.115 + 0.55 * e;
      ry = Math.PI - 0.07 + 0.16 * e;
    }
    if (!this.knifeCutFlag && u >= 0.695) {
      this.knifeCutFlag = true;
      this.onCutComplete();
    }
    g.position.set(x, y, z);
    g.quaternion.setFromEuler(_e.set(rx, ry, rz));
    if (u >= 1) {
      this.knifeActive = false;
      g.visible = false;
      this.slicing = false;
      this.busy = false;
      this.emitState();
    }
  }

  private knifeImpact(index: number, tCut: number) {
    const cutY = FRUIT_Y + CUT_Y;
    const contactX = lerp(1.0, -1.0, clamp(tCut, 0, 1));
    const pulses = [0.27, 0.13, 0.1];
    const shakes = [0.09, 0.045, 0.035];
    this.addPulse(pulses[index]);
    this.shakeAmt = Math.max(this.shakeAmt, shakes[index]);
    this.lattice.pulse(index === 0 ? 0.55 : 0.28);
    this.sound.snap();
    for (let i = 0; i < 12; i++) {
      this.droplets.spawn(
        contactX + (this.rng() - 0.5) * 0.36, cutY + 0.03 + (this.rng() - 0.5) * 0.12, 0.36 + this.rng() * 0.4,
        (this.rng() - 0.5) * 1.7, 0.2 + this.rng() * 1.5, 0.4 + this.rng() * 1.6,
        3.5 + this.rng() * 5, 0.35 + this.rng() * 0.4,
        this.dropletColors[Math.floor(this.rng() * this.dropletColors.length)],
      );
    }
    if (index === 0) this.floor.addSplat(0.7, 0.34, 0.1, 350, 21);
    if (index === 2) this.floor.addSplat(-0.62, 0.3, 0.09, 351, 22);
  }

  private updateCapLift(dt: number) {
    if (this.capMode !== 'lifting') return;
    this.capT += dt / CAP_LIFT_DURATION;
    const p = Math.min(1, this.capT);
    const e = smoothstep(0, 1, p);
    const p0x = 0, p0y = CUT_Y, p0z = 0;
    const p1x = 0.02, p1y = CUT_Y + 0.52, p1z = 0.06;
    const close = this.isNarrow;
    const p2x = close ? 0.8 : 0.9, p2y = close ? 0.18 : 0.2, p2z = close ? -0.3 : -0.08;
    const p3 = close ? CAP_REST_NARROW : CAP_REST;
    const u = 1 - e;
    const bx = u * u * u * p0x + 3 * u * u * e * p1x + 3 * u * e * e * p2x + e * e * e * p3.x;
    const by = u * u * u * p0y + 3 * u * u * e * p1y + 3 * u * e * e * p2y + e * e * e * p3.y + Math.sin(p * Math.PI) * 0.09;
    const bz = u * u * u * p0z + 3 * u * u * e * p1z + 3 * u * e * e * p2z + e * e * e * p3.z;
    this.capGroup.position.set(bx, by, bz);
    const rx = CAP_REST_EULER.x * smoothstep(0.18, 1, p) + 0.16 * Math.sin(p * Math.PI * 2) * (1 - p);
    const ry = CAP_REST_EULER.y * smoothstep(0.12, 1, p);
    const rz = CAP_REST_EULER.z * smoothstep(0.2, 1, p) + 0.1 * Math.sin(p * 7.5) * (1 - p);
    this.capGroup.quaternion.setFromEuler(_e.set(rx, ry, rz));
    if (p >= 1) {
      this.capMode = 'rest';
      this.capGroup.position.copy(p3);
      this.capGroup.quaternion.setFromEuler(CAP_REST_EULER);
    }
  }

  // ───────────────────────────── petals & arils ─────────────────────────────

  private forcePetalTransforms() {
    for (const p of this.petals) p.pivot.quaternion.setFromAxisAngle(p.axis, -p.angle);
  }

  private updatePetalSprings(dt: number) {
    for (const p of this.petals) {
      if (p.pending !== null) {
        if (p.delay > 0) {
          p.delay -= dt;
        }
        if (p.delay <= 0) {
          p.target = p.pending;
          p.pending = null;
          p.vel += 0.3;
        }
      }
      const k = 36;
      const c = 5.6;
      // two substeps keep the spring stable at low frame rates
      const h = dt * 0.5;
      for (let s = 0; s < 2; s++) {
        const acc = (p.target - p.angle) * k - p.vel * c;
        p.vel += acc * h;
        p.angle += p.vel * h;
      }
      p.angle = clamp(p.angle, -0.12, 2.3);
      p.pivot.quaternion.setFromAxisAngle(p.axis, -p.angle);
    }
  }

  private processDelayed() {
    if (this.delayed.length === 0) return;
    let w = 0;
    for (let i = 0; i < this.delayed.length; i++) {
      const ev = this.delayed[i];
      if (ev.at <= this.simTime) ev.fn();
      else this.delayed[w++] = ev;
    }
    this.delayed.length = w;
  }

  private processReleaseQueue() {
    if (this.releaseQueue.length === 0) return;
    const bob = this.fruitGroup.position.y - FRUIT_Y;
    let w = 0;
    for (let q = 0; q < this.releaseQueue.length; q++) {
      const job = this.releaseQueue[q];
      if (job.at > this.simTime) {
        this.releaseQueue[w++] = job;
        continue;
      }
      const i = job.i;
      if (this.arilState[i] !== AR_IN) continue;
      const cid = this.arilChunk[i];
      if (cid >= 0) {
        const chunk = this.chunks.find((c) => c.id === cid);
        if (chunk) {
          this.arilPos[i].copy(this.arilChunkLocalPos[i]).applyQuaternion(chunk.quat).add(chunk.mesh.position);
          this.arilDynQuat[i].copy(chunk.quat).multiply(this.arilChunkLocalQuat[i]);
        } else {
          this.arilPos[i].set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y + bob, this.arilBase[i].z);
          this.arilDynQuat[i].copy(this.arilBaseQuat[i]);
        }
        this.arilChunk[i] = -1;
      } else {
        this.arilPos[i].set(
          this.arilBase[i].x + (this.rng() - 0.5) * 0.03,
          this.arilBase[i].y + FRUIT_Y + bob,
          this.arilBase[i].z + (this.rng() - 0.5) * 0.03,
        );
        this.arilDynQuat[i].copy(this.arilBaseQuat[i]);
      }
      this.arilState[i] = AR_FALL;
      this.arilVel[i].set(job.vx, job.vy, job.vz);
      this.arilAngVel[i].set((this.rng() - 0.5) * 6, (this.rng() - 0.5) * 6, (this.rng() - 0.5) * 6);
      const intact = this.rng() < 0.06;
      this.arilIntact[i] = intact ? 1 : 0;
      this.arilBounce[i] = intact || this.rng() < 0.24 ? 1 : 0;
      this.arilRestT[i] = 0;
      this.arilCrushT[i] = 0;
    }
    this.releaseQueue.length = w;
  }

  private simulateArils(dt: number) {
    const falling: number[] = [];
    const drag = Math.exp(-dt * 0.16);
    for (let i = 0; i < this.arilCount; i++) {
      const st = this.arilState[i];
      if (st === AR_FALL) {
        falling.push(i);
        const vel = this.arilVel[i], pos = this.arilPos[i], sc = this.arilScale[i];
        vel.y -= 6.4 * dt;
        vel.x *= drag;
        vel.z *= drag;
        vel.y *= 1 - 0.04 * dt;
        // Profile-aware deflection around the lower bowl, closed petals, and resting free-cut chunks
        if (!this.customSliced) {
          const fruitLocalY = pos.y - this.fruitGroup.position.y;
          if (fruitLocalY > -0.975 && fruitLocalY < -0.53) {
            // Stationary curved lower bowl silhouette
            const bowlR = Math.max(0.18, bodyRadius(fruitLocalY) - shellOffsetAt(fruitLocalY) * 0.5);
            const r = Math.hypot(pos.x, pos.z);
            if (r < bowlR + sc.x) {
              const inv = 1 / Math.max(r, 0.045);
              vel.x += pos.x * inv * 6.8 * dt;
              vel.z += pos.z * inv * 6.8 * dt;
            }
          } else if (fruitLocalY >= -0.53 && fruitLocalY <= CUT_Y) {
            // Deflect only against petal sectors that remain mostly closed; opened petals pour cleanly
            const ang = Math.atan2(pos.z, pos.x);
            let k = Math.round((ang - Math.PI / 6) / SECTOR_SPAN) % 6;
            if (k < 0) k += 6;
            const petal = this.petals[k];
            if (petal && petal.angle < 0.28) {
              const wallR = Math.max(0.25, bodyRadius(fruitLocalY) - shellOffsetAt(fruitLocalY) * 0.45);
              const r = Math.hypot(pos.x, pos.z);
              if (Math.abs(r - wallR) < sc.x + 0.06) {
                const inv = 1 / Math.max(r, 0.045);
                const push = r < wallR ? -1 : 1;
                vel.x += pos.x * inv * push * 5.2 * dt;
                vel.z += pos.z * inv * push * 5.2 * dt;
              }
            }
          }
        } else {
          // Gentle push outside resting/floating free-cut chunks so seeds bounce cleanly beside halves
          for (const ch of this.chunks) {
            const dx = pos.x - ch.mesh.position.x;
            const dy = pos.y - ch.mesh.position.y;
            const dz = pos.z - ch.mesh.position.z;
            if (Math.abs(dy) < ch.halfHeight * 0.72) {
              const d = Math.hypot(dx, dz);
              const avoid = ch.radius * 0.48 + sc.x;
              if (d < avoid && d > 0.01) {
                const inv = 1 / d;
                vel.x += dx * inv * 4.5 * dt;
                vel.z += dz * inv * 4.5 * dt;
              }
            }
          }
        }
        pos.addScaledVector(vel, dt);
        this.integrateSpin(i, dt);
        const contactY = FLOOR_Y + sc.y * 0.98;
        if (pos.y <= contactY && vel.y < 0) this.floorContact(i, contactY, false);
        else if (pos.y > 9 || Math.abs(pos.x) > 12 || Math.abs(pos.z) > 12) this.arilState[i] = AR_HIDDEN;
      } else if (st === AR_EXPLODE) {
        const vel = this.arilVel[i], pos = this.arilPos[i], sc = this.arilScale[i];
        vel.y -= 7.2 * dt;
        pos.addScaledVector(vel, dt);
        this.integrateSpin(i, dt * 1.25);
        const contactY = FLOOR_Y + sc.y * 0.96;
        if (pos.y <= contactY && vel.y < 0) this.floorContact(i, contactY, true);
        else if (pos.y > 12 || Math.abs(pos.x) > 14 || Math.abs(pos.z) > 14 || this.arilRestT[i] > 5) this.arilState[i] = AR_HIDDEN;
      } else if (st === AR_CAM) {
        this.arilPos[i].addScaledVector(this.arilVel[i], dt);
        this.arilRestT[i] += dt;
        this.integrateSpin(i, dt * 1.6);
        if (this.arilRestT[i] > 0.78) this.arilState[i] = AR_HIDDEN;
      } else if (st === AR_CRUSH) {
        this.arilCrushT[i] += dt;
        if (this.arilCrushT[i] >= 0.25) this.arilState[i] = AR_HIDDEN;
      } else if (st === AR_REST) {
        const pos = this.arilPos[i], vel = this.arilVel[i];
        const sp = Math.hypot(vel.x, vel.z);
        if (sp > 0.012) {
          pos.x = clamp(pos.x + vel.x * dt, -5.5, 5.5);
          pos.z = clamp(pos.z + vel.z * dt, -5.5, 5.5);
          const f = Math.exp(-dt * 4.2);
          vel.x *= f;
          vel.z *= f;
          _q.setFromAxisAngle(_v.set(0, 1, 0), sp * dt * 5);
          this.arilDynQuat[i].premultiply(_q);
        }
        this.arilRestT[i] += dt;
      }
    }

    // light mutual deflection while grains are in free fall
    if (falling.length > 1 && falling.length <= 200) {
      for (let a = 0; a < falling.length; a++) {
        const i = falling[a];
        const pi = this.arilPos[i];
        for (let b = a + 1; b < falling.length; b++) {
          const j = falling[b];
          const pj = this.arilPos[j];
          const dx = pj.x - pi.x, dy = pj.y - pi.y, dz = pj.z - pi.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          const min = (this.arilScale[i].x + this.arilScale[j].x) * 0.82;
          if (d2 < min * min && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            const push = (min - d) * 0.5;
            const nx = dx / d, ny = dy / d, nz = dz / d;
            pi.x -= nx * push; pi.y -= ny * push; pi.z -= nz * push;
            pj.x += nx * push; pj.y += ny * push; pj.z += nz * push;
            const rel = (this.arilVel[j].x - this.arilVel[i].x) * nx + (this.arilVel[j].y - this.arilVel[i].y) * ny + (this.arilVel[j].z - this.arilVel[i].z) * nz;
            if (rel < 0) {
              const imp = rel * 0.28;
              this.arilVel[i].x += nx * imp; this.arilVel[i].y += ny * imp; this.arilVel[i].z += nz * imp;
              this.arilVel[j].x -= nx * imp; this.arilVel[j].y -= ny * imp; this.arilVel[j].z -= nz * imp;
            }
          }
        }
      }
    }
  }

  private integrateSpin(i: number, dt: number) {
    const ang = this.arilAngVel[i];
    const len = ang.length();
    if (len > 0.001) {
      _q.setFromAxisAngle(_v.copy(ang).multiplyScalar(1 / len), len * dt);
      this.arilDynQuat[i].premultiply(_q);
    }
  }

  private floorContact(i: number, contactY: number, exploding: boolean) {
    const pos = this.arilPos[i], vel = this.arilVel[i], sc = this.arilScale[i];
    if (this.arilBounce[i] > 0 && !this.arilIntact[i]) {
      this.arilBounce[i]--;
      pos.y = contactY;
      vel.y = -vel.y * (0.23 + this.rng() * 0.1);
      vel.x *= 0.58;
      vel.z *= 0.58;
      this.arilAngVel[i].multiplyScalar(0.55);
      this.floor.addSplat(pos.x, pos.z, 0.065 + sc.x * 0.7, 350 + this.rng() * 8, Math.floor(this.rng() * 1e9));
      this.sound.drop(0.35);
      return;
    }
    if (this.arilIntact[i]) {
      this.arilState[i] = AR_REST;
      pos.y = contactY + 0.003;
      this.arilRestT[i] = 0;
      if (exploding) vel.set(0, 0, 0);
      else {
        vel.x *= 0.2;
        vel.z *= 0.2;
        vel.y = 0;
      }
      this.sound.drop(0.7);
      return;
    }
    this.crushAril(i, contactY);
  }

  private crushAril(i: number, contactY: number) {
    const pos = this.arilPos[i];
    pos.y = contactY * 0.93;
    this.arilState[i] = AR_CRUSH;
    this.arilCrushT[i] = 0;
    this.arilVel[i].set(0, 0, 0);
    this.arilAngVel[i].multiplyScalar(0.1);
    const r = 0.165 + this.arilScale[i].x * 2.1 + this.rng() * 0.085;
    this.floor.addSplat(pos.x, pos.z, r, 344 + this.rng() * 18, Math.floor(this.rng() * 1e9));
    const nDrops = 2 + Math.floor(this.rng() * 3);
    for (let j = 0; j < nDrops; j++) {
      const a = this.rng() * Math.PI * 2;
      const sp = 0.45 + this.rng() * 1.25;
      this.droplets.spawn(
        pos.x, FLOOR_Y + 0.05, pos.z,
        Math.cos(a) * sp, 0.9 + this.rng() * 1.35, Math.sin(a) * sp,
        4 + this.rng() * 5.5, 0.42 + this.rng() * 0.3,
        this.dropletColors[Math.floor(this.rng() * this.dropletColors.length)],
      );
    }
    this.sound.drop(0.55 + this.rng() * 0.35);
    if (this.simTime - this.lastSplatSound > 0.045) {
      this.lastSplatSound = this.simTime;
      this.sound.splat(0.6 + this.rng() * 0.4);
    }
    this.contactFade = Math.min(1, this.contactFade);
  }

  private updateArilMatrices(bob: number) {
    const outer = this.arilOuter, inner = this.arilInner;
    for (let i = 0; i < this.arilCount; i++) {
      const st = this.arilState[i];
      const sc = this.arilScale[i];
      const boost = this.seedPicker ? this.seedPicker.getScaleBoost(i) : 1.0;
      if (st === AR_GRABBED) {
        _p.copy(this.seedPicker.heldPos);
        _q.copy(this.seedPicker.heldTiltQuat);
        _s.copy(sc).multiplyScalar(boost);
      } else if (st === AR_IN) {
        const cid = this.arilChunk[i];
        if (cid >= 0) {
          const ch = this.chunks.find((c) => c.id === cid);
          if (ch) {
            _p.copy(this.arilChunkLocalPos[i]).applyQuaternion(ch.quat).add(ch.mesh.position);
            _q.copy(ch.quat).multiply(this.arilChunkLocalQuat[i]);
            _s.copy(sc).multiplyScalar(boost);
          } else {
            _p.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y + bob, this.arilBase[i].z);
            _q.copy(this.arilBaseQuat[i]);
            _s.copy(sc).multiplyScalar(boost);
          }
        } else {
          _p.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y + bob, this.arilBase[i].z);
          _q.copy(this.arilBaseQuat[i]);
          _s.copy(sc).multiplyScalar(boost);
        }
      } else if (st === AR_FALL || st === AR_EXPLODE || st === AR_CAM) {
        _p.copy(this.arilPos[i]);
        _q.copy(this.arilDynQuat[i]);
        _s.copy(sc).multiplyScalar(boost);
      } else if (st === AR_REST) {
        _p.copy(this.arilPos[i]);
        _q.copy(this.arilDynQuat[i]);
        _s.set(sc.x * 1.04 * boost, sc.y * 0.84 * boost, sc.z * 1.04 * boost);
      } else if (st === AR_CRUSH) {
        const t = clamp(this.arilCrushT[i] / 0.25, 0, 1);
        const e = easeOutCubic(t);
        _p.copy(this.arilPos[i]);
        _q.copy(this.arilDynQuat[i]);
        _s.set(sc.x * (1 + 0.78 * e), sc.y * (1 - 0.87 * e), sc.z * (1 + 0.78 * e));
      } else {
        _p.set(0, -99, 0);
        _q.identity();
        _s.set(0, 0, 0);
      }
      _m4.compose(_p, _q, _s);
      outer.setMatrixAt(i, _m4);
      _s.multiplyScalar(0.44);
      _m4.compose(_p, _q, _s);
      inner.setMatrixAt(i, _m4);
    }
    outer.instanceMatrix.needsUpdate = true;
    inner.instanceMatrix.needsUpdate = true;
  }

  // ───────────────────────────── explosion ─────────────────────────────

  private updateExplosion(dt: number) {
    const ANT = 0.24;
    if (!this.explodeBurst) {
      // anticipation squash with a low wobble
      this.explodeT += dt;
      const t = clamp(this.explodeT / ANT, 0, 1);
      const s = Math.sin(Math.PI * t);
      this.fruitGroup.position.set(Math.sin(t * 66) * 0.02 * s, FRUIT_Y, 0);
      this.fruitGroup.rotation.set(0, 0, Math.sin(t * 82) * 0.016 * s);
      this.fruitGroup.scale.set(1 + 0.115 * s, 1 - 0.19 * s, 1 + 0.115 * s);
      this.shakeAmt = Math.max(this.shakeAmt, 0.012 + 0.035 * s);
      this.addPulse(dt * 0.42 * s);
      if (t >= 1) this.detonate();
      return;
    }

    const rng = this.rng;
    if (this.customSliced) {
      for (const c of this.chunks) {
        if (c.settled) continue;
        c.vel.y -= 7.8 * dt;
        c.pos.addScaledVector(c.vel, dt);
        this.rotateSimQuat(c.quat, c.angVel.lengthSq() > 1e-4 ? _v.copy(c.angVel).normalize() : _v.set(1, 0, 0), c.angVel.length(), dt);
        const floorC = FLOOR_Y + c.halfHeight;
        if (c.pos.y < floorC && c.vel.y < 0) {
          c.pos.y = floorC;
          if (Math.abs(c.vel.y) > 1.0) {
            c.vel.y *= -0.3;
            c.vel.x *= 0.56;
            c.vel.z *= 0.56;
            c.angVel.multiplyScalar(0.5);
          } else {
            c.settled = true;
            c.vel.set(0, 0, 0);
            c.angVel.set(0, 0, 0);
          }
        }
        c.mesh.position.copy(c.pos);
        c.mesh.quaternion.copy(c.quat);
      }
    }
    const floorPetal = FLOOR_LOCAL + 0.36;
    for (let k = 0; k < 6; k++) {
      if (this.petalSimSettled[k]) continue;
      const pos = this.petalSimPos[k], vel = this.petalSimVel[k], q = this.petalSimQuat[k];
      vel.y -= 7.8 * dt;
      pos.addScaledVector(vel, dt);
      this.rotateSimQuat(q, this.petalSimAxis[k], this.petalSimSpin[k], dt);
      if (pos.y < floorPetal && vel.y < 0) {
        pos.y = floorPetal;
        if (Math.abs(vel.y) > 1.0) {
          vel.y *= -0.3;
          vel.x *= 0.55;
          vel.z *= 0.55;
          this.petalSimSpin[k] *= 0.5;
        } else {
          this.petalSimSettled[k] = true;
          vel.set(0, 0, 0);
          this.petalSimSpin[k] = 0;
        }
      }
      const pivot = this.petals[k].pivot;
      pivot.position.copy(pos);
      pivot.quaternion.copy(q);
    }

    if (!this.capSimSettled) {
      const floorCap = FLOOR_LOCAL + 0.5;
      this.capSimVel.y -= 7.8 * dt;
      this.capSimPos.addScaledVector(this.capSimVel, dt);
      this.rotateSimQuat(this.capSimQuat, this.capSimAxis, this.capSimSpin, dt);
      if (this.capSimPos.y < floorCap && this.capSimVel.y < 0) {
        this.capSimPos.y = floorCap;
        if (Math.abs(this.capSimVel.y) > 1.0) {
          this.capSimVel.y *= -0.3;
          this.capSimVel.x *= 0.58;
          this.capSimVel.z *= 0.58;
          this.capSimSpin *= 0.5;
        } else {
          this.capSimSettled = true;
          this.capSimVel.set(0, 0, 0);
          this.capSimSpin = 0;
        }
      }
      this.capGroup.position.copy(this.capSimPos);
      this.capGroup.quaternion.copy(this.capSimQuat);
    }

    // rind shards
    let dirty = false;
    const floorShard = FLOOR_LOCAL + 0.03;
    for (let j = 0; j < this.shardCount; j++) {
      if (this.shardLife[j] <= 0) continue;
      dirty = true;
      this.shardLife[j] -= dt;
      const pos = this.shardPos[j], vel = this.shardVel[j], q = this.shardQuat[j];
      if (this.shardLife[j] <= 0) {
        _m4.compose(_v.set(0, -99, 0), _q.identity(), _s.set(0, 0, 0));
        this.shardMesh.setMatrixAt(j, _m4);
        continue;
      }
      vel.y -= 8.6 * dt;
      pos.addScaledVector(vel, dt);
      this.rotateSimQuat(q, this.shardAxis[j], this.shardSpin[j], dt);
      if (pos.y < floorShard && vel.y < 0) {
        pos.y = floorShard;
        if (this.shardBounce[j] > 0 && Math.abs(vel.y) > 0.75) {
          this.shardBounce[j]--;
          vel.y *= -0.34;
          vel.x *= 0.6;
          vel.z *= 0.6;
          this.shardSpin[j] *= 0.58;
          if (rng() < 0.4) this.floor.addSplat(pos.x, pos.z, 0.1 + rng() * 0.12, 348 + rng() * 10, Math.floor(rng() * 1e9));
        } else {
          vel.set(0, 0, 0);
          this.shardSpin[j] = 0;
        }
      }
      const lifeFade = smoothstep(0, 0.7, this.shardLife[j]);
      const s = this.shardScale[j] * lifeFade;
      _m4.compose(pos, q, _s.set(s, s, s));
      this.shardMesh.setMatrixAt(j, _m4);
    }
    if (dirty) this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  private rotateSimQuat(q: THREE.Quaternion, axis: THREE.Vector3, spin: number, dt: number) {
    if (Math.abs(spin) < 0.001) return;
    _q2.setFromAxisAngle(axis, spin * dt);
    q.premultiply(_q2);
  }

  private detonate() {
    this.explodeBurst = true;
    this.explodeT = 0;
    this.stage = 'exploded';
    this.busy = false;
    this.slicing = false;
    this.knifeActive = false;
    this.knifeGroup.visible = false;

    const fg = this.fruitGroup;
    fg.position.set(0, FRUIT_Y, 0);
    fg.rotation.set(0, 0, 0);
    fg.scale.set(1, 1, 1);
    const center = _v.set(0, FRUIT_Y, 0);
    _camDir.copy(this.camera.position).sub(center).normalize();
    const rng = this.rng;

    // free-cut chunks fly outward and tumble across the slate floor
    if (this.customSliced) {
      for (const c of this.chunks) {
        c.anchored = false;
        c.settled = false;
        const dirX = c.pos.x;
        const dirZ = c.pos.z;
        const dLen = Math.hypot(dirX, dirZ) || 1;
        const speed = 2.6 + rng() * 2.8;
        c.vel.set(
          (dirX / dLen) * speed + (rng() - 0.5) * 1.6 + _camDir.x * (1.1 + rng() * 1.8),
          2.2 + rng() * 2.4 + _camDir.y * 0.8,
          (dirZ / dLen) * speed + (rng() - 0.5) * 1.6 + _camDir.z * (1.1 + rng() * 1.8),
        );
        c.angVel.set((rng() - 0.5) * 7, (rng() - 0.5) * 7, (rng() - 0.5) * 7);
        c.mesh.castShadow = false;
      }
    }

    // petals fly off as spinning, curved shells
    for (let k = 0; k < 6; k++) {
      const p = this.petals[k];
      if (!this.customSliced) {
        const pos = this.petalSimPos[k].copy(p.pivot.position);
        const vel = this.petalSimVel[k];
        const outX = Math.cos(p.centerAngle), outZ = Math.sin(p.centerAngle);
        const speed = 2.5 + rng() * 2.8;
        vel.set(
          outX * speed + (rng() - 0.5) * 1.4 + _camDir.x * (1.2 + rng() * 1.9),
          2.0 + rng() * 2.4 + _camDir.y * 0.9,
          outZ * speed + (rng() - 0.5) * 1.4 + _camDir.z * (1.2 + rng() * 1.9),
        );
        this.petalSimQuat[k].copy(p.pivot.quaternion);
        this.petalSimAxis[k].set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
        this.petalSimSpin[k] = (3.2 + rng() * 6.5) * (rng() > 0.5 ? 1 : -1);
        this.petalSimSettled[k] = false;
        p.pivot.position.copy(pos);
      } else {
        this.petalSimSettled[k] = true;
      }
      p.mesh.castShadow = false;
      p.septa.castShadow = false;
    }

    // cap / crown tumbles away
    if (!this.capIncludedInChunks) {
      this.capSimPos.copy(this.capGroup.position);
      this.capSimQuat.copy(this.capGroup.quaternion);
      this.capSimVel.set(
        _camDir.x * (1.5 + rng() * 1.5) + (rng() - 0.5) * 2.6,
        2.5 + rng() * 1.9,
        _camDir.z * (1.5 + rng() * 1.5) + (rng() - 0.5) * 1.6,
      );
      this.capSimAxis.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
      this.capSimSpin = (4 + rng() * 5) * (rng() > 0.5 ? 1 : -1);
      this.capSimSettled = false;
    } else {
      this.capSimSettled = true;
    }
    this.capMesh.castShadow = false;
    this.crownMesh.castShadow = false;
    this.baseMesh.visible = false;
    this.baseMesh.castShadow = false;

    // arils: hundreds of high-velocity ruby diamonds, a few aimed past the lens
    const camRight = _v2.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const camShots = this.lowPower ? 16 : 26;
    const startIdx = Math.floor(rng() * this.arilCount);
    for (let n = 0; n < this.arilCount; n++) {
      const i = (n + startIdx) % this.arilCount;
      const st = this.arilState[i];
      const pos = this.arilPos[i];
      if (st === AR_IN) {
        const cid = this.arilChunk[i];
        if (cid >= 0) {
          const ch = this.chunks.find((c) => c.id === cid);
          if (ch) pos.copy(this.arilChunkLocalPos[i]).applyQuaternion(ch.quat).add(ch.mesh.position);
          else pos.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y, this.arilBase[i].z);
        } else {
          pos.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y, this.arilBase[i].z);
        }
      } else if (st === AR_HIDDEN) {
        pos.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y, this.arilBase[i].z);
      }
      this.arilChunk[i] = -1;
      this.arilDynQuat[i].copy(this.arilBaseQuat[i]);
      this.arilRestT[i] = 0;
      this.arilCrushT[i] = 0;
      this.arilVel[i].set(0, 0, 0);
      this.arilAngVel[i].set((rng() - 0.5) * 11, (rng() - 0.5) * 11, (rng() - 0.5) * 11);
      if (n < camShots) {
        // fly within a hand's width of the lens
        const side = (rng() - 0.5) * (this.lowPower ? 0.95 : 1.7);
        const lift = (rng() - 0.5) * (this.lowPower ? 0.8 : 1.25);
        const target = new THREE.Vector3()
          .copy(this.camera.position)
          .addScaledVector(camRight, side)
          .addScaledVector(camUp, lift)
          .addScaledVector(camFwd, 0.32 + rng() * 0.35);
        const tHit = 0.3 + rng() * 0.14;
        this.arilVel[i].copy(target).sub(pos).multiplyScalar(1 / tHit);
        this.arilState[i] = AR_CAM;
      } else {
        const dx = pos.x, dy = pos.y - FRUIT_Y, dz = pos.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        const speed = 3.3 + rng() * 5.4;
        this.arilVel[i].set(
          (dx / len) * speed + _camDir.x * (1.2 + rng() * 3.8) + (rng() - 0.5) * 1.8,
          (dy / len) * speed + 0.9 + rng() * 2.7 + _camDir.y * 1.1,
          (dz / len) * speed + _camDir.z * (1.2 + rng() * 3.8) + (rng() - 0.5) * 1.8,
        );
        this.arilState[i] = AR_EXPLODE;
        this.arilIntact[i] = rng() < 0.07 ? 1 : 0;
        this.arilBounce[i] = rng() < 0.28 ? 1 : 0;
      }
    }

    // rind shards
    const floorR = 0.9;
    for (let j = 0; j < this.shardCount; j++) {
      const a = rng() * Math.PI * 2;
      const y = -0.25 + rng() * 1.25;
      const r = Math.sqrt(Math.max(0, 1 - ((y - 0.5) / 1.1) ** 2)) * floorR;
      const pos = this.shardBase[j].set(Math.cos(a) * r, y + FRUIT_Y, Math.sin(a) * r);
      this.shardPos[j].copy(pos);
      const speed = 3.2 + rng() * 5.6;
      this.shardVel[j].set(
        Math.cos(a) * speed + _camDir.x * (1.1 + rng() * 3.4) + (rng() - 0.5) * 1.6,
        1.6 + rng() * 3.2 + _camDir.y,
        Math.sin(a) * speed + _camDir.z * (1.1 + rng() * 3.4) + (rng() - 0.5) * 1.6,
      );
      this.shardQuat[j].setFromEuler(_e.set(rng() * 6.28, rng() * 6.28, rng() * 6.28));
      this.shardAxis[j].set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
      this.shardSpin[j] = (4 + rng() * 10) * (rng() > 0.5 ? 1 : -1);
      this.shardLife[j] = 4.2 + rng() * 1.2;
      this.shardBounce[j] = 1;
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;

    // effects
    this.addPulse(0.58);
    this.shakeAmt = Math.max(this.shakeAmt, 0.21);
    this.lattice.scatterBurst(1.25);
    this.lattice.pulse(1.5);
    this.sound.explode();
    this.pendingSnapshot = true;
    this.emitState();
  }

  private captureHalftoneSnapshot(): string | null {
    try {
      const src = this.renderer.domElement;
      const cw = 320;
      const ch = 200;
      const off = document.createElement('canvas');
      off.width = cw;
      off.height = ch;
      const ctx = off.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#181112';
      ctx.fillRect(0, 0, cw, ch);
      // Center-crop draw from WebGL buffer right after post.render()
      const sr = src.width / Math.max(1, src.height);
      const dr = cw / ch;
      let sx = 0, sy = 0, sw = src.width, sh = src.height;
      if (sr > dr) {
        sw = src.height * dr;
        sx = (src.width - sw) * 0.5;
      } else {
        sh = src.width / dr;
        sy = (src.height - sh) * 0.5;
      }
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, cw, ch);
      // Convert to dramatic vintage newsprint flash-photo halftone monochrome
      const img = ctx.getImageData(0, 0, cw, ch);
      const d = img.data;
      ctx.fillStyle = '#efe3c6';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#1e1615';
      const step = 4;
      for (let y = 0; y < ch; y += step) {
        for (let x = 0; x < cw; x += step) {
          const idx = (y * cw + x) * 4;
          const lum = (0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2]) / 255;
          // Lift studio darks and boost specular aril highlights for authentic press readability
          const lifted = clamp(Math.pow(lum, 0.52) * 1.18, 0, 1);
          // Subtle soft flash vignette so the center fruit blast reads clearly on newsprint
          const nx = (x / cw - 0.5) * 1.6;
          const ny = (y / ch - 0.48) * 1.6;
          const vig = clamp(1 - (nx * nx + ny * ny) * 0.25, 0.55, 1);
          const ink = clamp(1 - lifted * vig, 0.08, 0.88);
          const rad = ink * step * 0.47;
          if (rad > 0.35) {
            ctx.beginPath();
            ctx.arc(x + step * 0.5, y + step * 0.5, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      return off.toDataURL('image/jpeg', 0.86);
    } catch {
      return null;
    }
  }

  // ───────────────────────────── disintegration ─────────────────────────────

  private sampleGeometry(matrix: THREE.Matrix4, geo: THREE.BufferGeometry, groupIndex: number, rng: () => number, out: THREE.Vector3) {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const idx = geo.index;
    let start = 0;
    let count = idx ? idx.count : pos.count;
    if (groupIndex >= 0 && geo.groups.length > 0) {
      const grp = geo.groups.find((g) => g.materialIndex === groupIndex);
      if (grp) {
        start = grp.start;
        count = grp.count;
      } else {
        const fallback = geo.groups[Math.min(groupIndex, geo.groups.length - 1)];
        start = fallback.start;
        count = fallback.count;
      }
    }
    const tris = Math.max(1, Math.floor(count / 3));
    const tri = Math.floor(rng() * tris);
    const i0 = start + tri * 3;
    const a = idx ? idx.getX(i0) : i0;
    const b = idx ? idx.getX(i0 + 1) : i0 + 1;
    const c = idx ? idx.getX(i0 + 2) : i0 + 2;
    let u = rng(), v = rng();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    out.set(
      pos.getX(a) * w + pos.getX(b) * u + pos.getX(c) * v,
      pos.getY(a) * w + pos.getY(b) * u + pos.getY(c) * v,
      pos.getZ(a) * w + pos.getZ(b) * u + pos.getZ(c) * v,
    );
    return out.applyMatrix4(matrix);
  }

  private buildParticleSnapshot(n: number) {
    const base = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const kinds = new Float32Array(n);
    const rng = mulberry32(7331);
    let idx = 0;
    let yMin = Infinity, yMax = -Infinity;

    const pick = (palette: THREE.Color[], vary = 0.16) => {
      _col.copy(palette[Math.floor(rng() * palette.length)]);
      const f = 1 - vary * 0.5 + rng() * vary;
      _col.r = clamp(_col.r * f, 0, 1.3);
      _col.g = clamp(_col.g * f, 0, 1.3);
      _col.b = clamp(_col.b * f * (0.94 + rng() * 0.12), 0, 1.3);
      return _col;
    };
    const put = (kind: number, kindColor: THREE.Color) => {
      if (idx >= n) return;
      base[idx * 3] = _sample.x;
      base[idx * 3 + 1] = _sample.y;
      base[idx * 3 + 2] = _sample.z;
      colors[idx * 3] = kindColor.r;
      colors[idx * 3 + 1] = kindColor.g;
      colors[idx * 3 + 2] = kindColor.b;
      kinds[idx] = kind;
      if (_sample.y < yMin) yMin = _sample.y;
      if (_sample.y > yMax) yMax = _sample.y;
      idx++;
    };

    const activeArils: number[] = [];
    for (let i = 0; i < this.arilCount; i++) {
      const st = this.arilState[i];
      if (st === AR_IN || st === AR_FALL || st === AR_REST || st === AR_GRABBED) activeArils.push(i);
    }

    if (this.customSliced && this.chunks.length > 0) {
      const arilShare = activeArils.length > 0 ? 0.4 * clamp(activeArils.length / Math.max(1, this.arilCount * 0.55), 0.16, 1) : 0;
      const nAril = Math.floor(n * arilShare);
      const nShell = n - nAril;
      const totalTris = this.chunks.reduce((acc, ch) => acc + Math.max(1, ch.triCount), 0);

      for (const ch of this.chunks) {
        const share = Math.max(1, Math.floor((nShell * Math.max(1, ch.triCount)) / totalTris));
        const g = ch.mesh.geometry;
        const m = ch.mesh.matrixWorld;
        const groups = g.groups;
        for (let c = 0; c < share && idx < n - nAril; c++) {
          const grp = groups.length > 0 ? groups[Math.floor(rng() * groups.length)] : null;
          const matIdx = grp ? grp.materialIndex ?? 0 : 0;
          this.sampleGeometry(m, g, matIdx, rng, _sample);
          if (matIdx === 1 || matIdx === 2 || matIdx === 4 || matIdx === 6) put(2, pick(this.pithPalette, 0.12));
          else if (matIdx === 5) put(3, pick(this.crownPalette));
          else put(0, pick(this.rindPalette));
        }
      }
      for (let c = 0; c < nAril && activeArils.length > 0; c++) {
        const i = activeArils[Math.floor(rng() * activeArils.length)];
        const st = this.arilState[i];
        if (st === AR_IN && this.arilChunk[i] >= 0) {
          const ch = this.chunks.find((cc) => cc.id === this.arilChunk[i]);
          if (ch) _sample.copy(this.arilChunkLocalPos[i]).applyQuaternion(ch.quat).add(ch.mesh.position);
          else _sample.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y, this.arilBase[i].z);
        } else if (st === AR_IN) {
          _sample.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y, this.arilBase[i].z);
        } else {
          _sample.copy(this.arilPos[i]);
        }
        _sample.x += (rng() - 0.5) * 0.08;
        _sample.y += (rng() - 0.5) * 0.08;
        _sample.z += (rng() - 0.5) * 0.08;
        put(1, pick(this.arilPalette, 0.22));
      }
      while (idx < n) {
        const ch = this.chunks[0];
        this.sampleGeometry(ch.mesh.matrixWorld, ch.mesh.geometry, -1, rng, _sample);
        put(0, pick(this.rindPalette));
      }
      if (!isFinite(yMin) || !isFinite(yMax)) {
        yMin = -1.1;
        yMax = 2.0;
      }
      this.nebula.setData(base, colors, kinds, idx, yMin - 0.02, yMax + 0.02);
      return;
    }

    const arilShare = activeArils.length > 0 ? 0.42 * clamp(activeArils.length / Math.max(1, this.arilCount * 0.55), 0.16, 1) : 0;
    const nAril = Math.floor(n * arilShare);
    const nCrown = Math.floor(n * 0.052);
    const nCapRind = Math.floor(n * 0.085);
    const nCapPith = Math.floor(n * 0.028);
    const nBaseRind = Math.floor(n * 0.05);
    const nBasePith = Math.floor(n * 0.02);
    const nPetalRind = n - nAril - nCrown - nCapRind - nCapPith - nBaseRind - nBasePith;
    const nPetalInner = Math.floor(nPetalRind * 0.16);
    const nPetalDetail = Math.floor(nPetalRind * 0.075);
    const nPetalOuter = nPetalRind - nPetalInner - nPetalDetail;

    const distribute = (total: number, k: number) => Math.floor(total / 6) + (k < total % 6 ? 1 : 0);

    // petal rind, inner pith, cut rims and septa
    for (let k = 0; k < 6; k++) {
      const p = this.petals[k];
      const m = p.mesh.matrixWorld;
      const cOuter = distribute(nPetalOuter, k);
      for (let c = 0; c < cOuter; c++) {
        const grp = rng() < 0.1 ? (rng() < 0.5 ? 4 : 5) : 0;
        this.sampleGeometry(m, p.mesh.geometry, grp, rng, _sample);
        put(0, pick(this.rindPalette));
      }
      const cInner = distribute(nPetalInner, k);
      for (let c = 0; c < cInner; c++) {
        this.sampleGeometry(m, p.mesh.geometry, 1, rng, _sample);
        put(2, pick(this.pithPalette, 0.1));
      }
      const cDetail = distribute(nPetalDetail, k);
      for (let c = 0; c < cDetail; c++) {
        if (rng() < 0.42) {
          this.sampleGeometry(p.septa.matrixWorld, p.septa.geometry, -1, rng, _sample);
          put(2, pick(this.pithPalette, 0.1));
        } else {
          this.sampleGeometry(m, p.mesh.geometry, rng() < 0.6 ? 2 : 3, rng, _sample);
          put(2, pick(this.pithPalette, 0.1));
        }
      }
    }

    // base bowl
    for (let c = 0; c < nBaseRind; c++) {
      this.sampleGeometry(this.baseMesh.matrixWorld, this.baseMesh.geometry, rng() < 0.7 ? 0 : 3, rng, _sample);
      put(0, pick(this.rindPalette));
    }
    for (let c = 0; c < nBasePith; c++) {
      const grp = rng() < 0.6 ? 1 : rng() < 0.5 ? 2 : 4;
      this.sampleGeometry(this.baseMesh.matrixWorld, this.baseMesh.geometry, grp, rng, _sample);
      put(2, pick(this.pithPalette, 0.1));
    }

    // cap dome + pith underside + crown
    for (let c = 0; c < nCapRind; c++) {
      this.sampleGeometry(this.capMesh.matrixWorld, this.capMesh.geometry, rng() < 0.82 ? 0 : 2, rng, _sample);
      put(0, pick(this.rindPalette));
    }
    for (let c = 0; c < nCapPith; c++) {
      this.sampleGeometry(this.capMesh.matrixWorld, this.capMesh.geometry, 1, rng, _sample);
      put(2, pick(this.pithPalette, 0.1));
    }
    for (let c = 0; c < nCrown; c++) {
      this.sampleGeometry(this.crownMesh.matrixWorld, this.crownMesh.geometry, -1, rng, _sample);
      put(3, pick(this.crownPalette));
    }

    // arils: ruby jewel embers
    for (let c = 0; c < nAril && activeArils.length > 0; c++) {
      const i = activeArils[Math.floor(rng() * activeArils.length)];
      const st = this.arilState[i];
      if (st === AR_IN) _sample.set(this.arilBase[i].x, this.arilBase[i].y + FRUIT_Y, this.arilBase[i].z);
      else _sample.copy(this.arilPos[i]);
      _sample.x += (rng() - 0.5) * 0.08;
      _sample.y += (rng() - 0.5) * 0.08;
      _sample.z += (rng() - 0.5) * 0.08;
      put(1, pick(this.arilPalette, 0.22));
    }
    // safety fill
    while (idx < n) {
      this.sampleGeometry(this.petals[0].mesh.matrixWorld, this.petals[0].mesh.geometry, 0, rng, _sample);
      put(0, pick(this.rindPalette));
    }
    if (!isFinite(yMin) || !isFinite(yMax)) {
      yMin = -1.1;
      yMax = 2.0;
    }
    this.nebula.setData(base, colors, kinds, idx, yMin - 0.02, yMax + 0.02);
  }

  private updateDisintegrationValues(dt: number) {
    if (this.disintegrating) {
      this.erode = Math.min(1, this.erode + dt / 2.0);
      this.swirl = Math.min(1, this.swirl + dt / 2.25);
    } else if (this.swirl > 0 || this.erode > 0) {
      this.swirl = Math.max(0, this.swirl - dt / 2.4);
      if (this.swirl <= 0.0001) {
        this.swirl = 0;
        this.erode = 0;
      } else {
        this.erode = Math.min(this.erode, this.swirl * 1.08);
        this.erode = Math.max(0.0001, this.erode);
      }
    }
    this.diss.uErode.value = this.erode;
  }

  private updateDisintegrationVisuals() {
    const pr = this.renderer.getPixelRatio();
    if (this.swirl > 0.0001 || this.disintegrating) {
      this.nebula.update(this.time, this.swirl, pr, this.pointerInCanvas ? this.pointerWorld : _far, this.reducedMotion);
    } else {
      this.nebula.points.visible = false;
    }
    const solidHidden = this.erode >= 0.992;
    this.fruitGroup.visible = !solidHidden;
    if (this.customSliced) {
      for (const c of this.chunks) c.mesh.visible = !solidHidden;
    }
    const arilHidden = solidHidden || (this.exploding && !this.explodeBurst);
    this.arilOuter.visible = !arilHidden;
    this.arilInner.visible = !arilHidden;
  }

  private setFruitShadows(on: boolean) {
    this.baseMesh.castShadow = on;
    for (const p of this.petals) {
      p.mesh.castShadow = on;
      p.septa.castShadow = false;
    }
    this.capMesh.castShadow = on;
    this.crownMesh.castShadow = on;
    for (const c of this.chunks) c.mesh.castShadow = on;
  }

  // ───────────────────────────── per-frame update ─────────────────────────────

  private update(dt: number) {
    this.simTime += dt;
    this.processDelayed();
    this.updateDisintegrationValues(dt);
    const frozen = this.disintegrating || this.swirl > 0.0001 || this.erode > 0.0001;
    const explodingNow = this.exploding || this.stage === 'exploded';

    if (explodingNow) {
      this.updateExplosion(dt);
      if (this.explodeBurst) {
        this.simulateArils(dt);
        this.updateArilMatrices(0);
      }
      this.seedPicker.update(dt, this.getSeedPickerCallbacks());
    } else if (frozen) {
      this.fruitGroup.position.set(0, FRUIT_Y, 0);
      this.fruitGroup.rotation.set(0, 0, 0);
      this.fruitGroup.scale.set(1, 1, 1);
      this.updateArilMatrices(0);
      this.seedPicker.update(dt, this.getSeedPickerCallbacks());
    } else {
      const bobAmp = this.reducedMotion ? 0.45 : 1;
      const bob = (Math.sin(this.time * 0.95) * 0.036 + Math.sin(this.time * 1.7 + 0.6) * 0.008) * bobAmp;
      this.fruitGroup.position.set(0, FRUIT_Y + bob, 0);
      this.fruitGroup.rotation.set(0, 0, 0);
      this.fruitGroup.scale.set(1, 1, 1);
      if (this.shakeT >= 0) {
        this.shakeT += dt;
        const dur = 0.72;
        const k = Math.max(0, 1 - this.shakeT / dur);
        const env = k * k;
        this.fruitGroup.position.x += Math.sin(this.shakeT * 58) * 0.055 * env;
        this.fruitGroup.position.z += Math.cos(this.shakeT * 47) * 0.028 * env;
        this.fruitGroup.rotation.z = Math.sin(this.shakeT * 49) * 0.036 * env;
        this.fruitGroup.rotation.x = Math.cos(this.shakeT * 41) * 0.018 * env;
        if (this.shakeT >= dur) this.shakeT = -1;
      }
      this.updatePetalSprings(dt);
      this.updateCapLift(dt);
      this.updateChunks(dt);
      this.processReleaseQueue();
      this.simulateArils(dt);
      const grabbedBaseQuat = this.seedPicker.isHolding ? this.arilBaseQuat[this.seedPicker.grabbedIndex] : undefined;
      this.seedPicker.update(dt, this.getSeedPickerCallbacks(), grabbedBaseQuat);
      this.updateArilMatrices(bob);
    }

    this.updateKnife(dt);
    if (this.mode === 'knife' && !this.knifeActive && !explodingNow && !frozen) {
      this.freeKnife.update(dt, this.camera, this.getFreeKnifeCallbacks(), this.time);
    }
    this.floor.update();
    this.droplets.update(dt, this.renderer.getPixelRatio(), this.reducedMotion);
    this.updateContact(dt);
    this.updateCamera(dt);
    this.updateDisintegrationVisuals();
    this.lattice.update(dt, this.time, this.theta, this.parallaxX, this.parallaxY);
    this.updatePulseShake(dt);
    this.post.render(dt, Math.max(0, this.pulse));

    // Synchronously capture a halftone newsprint frame right after the detonation render pass
    if (this.pendingSnapshot) {
      this.pendingSnapshot = false;
      const snap = this.captureHalftoneSnapshot();
      this.opts.onExplodeBurst(snap);
    }
  }

  private updateContact(dt: number) {
    const target = this.stage === 'exploded' ? 0 : 1 - this.erode * 0.95;
    this.contactFade = damp(this.contactFade, target, 6, dt);
    const scale = 1 + this.erode * 0.22 + (this.exploding ? 0.14 : 0) + (this.stage === 'empty' ? 0.1 : 0);
    this.floor.setContact(this.contactFade, scale);
  }

  private updateCamera(dt: number) {
    if (!this.dragging && (Math.abs(this.throwTheta) + Math.abs(this.throwPhi) > 0.002)) {
      this.targetTheta += this.throwTheta * dt;
      this.targetPhi = clamp(this.targetPhi + this.throwPhi * dt, 0.55, 1.72);
      const decay = Math.exp(-dt * 3.2);
      this.throwTheta *= decay;
      this.throwPhi *= decay;
    }
    if (!this.reducedMotion && !this.interacted && this.stage === 'whole' && !this.exploding) {
      this.targetTheta += dt * 0.052;
    }
    this.theta = damp(this.theta, this.targetTheta, 8.5, dt);
    this.phi = damp(this.phi, this.targetPhi, 8.5, dt);
    this.zoom = damp(this.zoom, this.targetZoom, 7.5, dt);
    this.parallaxX = damp(this.parallaxX, this.pointerInCanvas ? this.pointerNdcX : 0, 3.2, dt);
    this.parallaxY = damp(this.parallaxY, this.pointerInCanvas ? this.pointerNdcY : 0, 3.2, dt);

    const dist = this.baseDist * this.zoom;
    this.lookY = damp(this.lookY, this.stage === 'exploded' ? 0.08 : 0.5, 1.4, dt);
    const cx = this.parallaxX * 0.055;
    const cy = this.lookY - this.parallaxY * 0.035;
    const sp = Math.sin(this.phi), cp = Math.cos(this.phi);
    const px = cx + dist * sp * Math.sin(this.theta);
    const py = cy + dist * cp;
    const pz = dist * sp * Math.cos(this.theta);

    const cam = this.camera;
    cam.position.set(px, py, pz);
    let lx = cx, ly = cy, lz = 0;
    if (this.shakeAmt > 0.0002) {
      const s = this.shakeAmt * (this.reducedMotion ? 0.22 : 1);
      const t = this.time * 62;
      cam.position.x += (Math.sin(t * 1.31) * 0.6 + Math.sin(t * 0.77 + 1.7) * 0.4) * s;
      cam.position.y += Math.sin(t * 1.73 + 0.5) * 0.5 * s;
      cam.position.z += Math.sin(t * 0.93 + 2.2) * 0.35 * s;
      lx += Math.sin(t * 0.81) * 0.12 * s;
      ly += Math.sin(t * 1.12 + 0.3) * 0.1 * s;
    }
    cam.lookAt(lx, ly, lz);
    cam.updateMatrixWorld();

    // pointer in the world (inverse-fisheye unwarped!), on a plane through the fruit, for nebula repulsion
    if (this.pointerInCanvas) {
      const unwarped = this.getUnwarpedNdc(this.pointerNdcX, this.pointerNdcY);
      _ray.setFromCamera(unwarped, cam);
      _ray.ray.at(dist, this.pointerWorld);
    } else {
      this.pointerWorld.set(99, 99, 99);
    }

    // pointer-reactive studio key & rim specular
    this.keyLight.position.set(3.8 + this.parallaxX * 0.9, 6.5 - this.parallaxY * 0.4, 4.4 + this.parallaxX * 0.35);
    this.rimLight.position.set(-2.8 - this.parallaxX * 0.55, 3.7 + this.parallaxY * 0.25, -4.7);
  }

  private updatePulseShake(dt: number) {
    // damped spring around zero: fast attack feel, gentle optical settling
    this.pulseVel += (-this.pulse * 64 - this.pulseVel * 11.5) * dt;
    this.pulse += this.pulseVel * dt;
    if (this.pulse < 0) {
      this.pulse = 0;
      if (this.pulseVel < 0) this.pulseVel = 0;
    }
    this.pulse = Math.min(this.pulse, 1.3);
    this.shakeAmt *= Math.exp(-dt * 4.6);
    if (this.shakeAmt < 0.0002) this.shakeAmt = 0;
  }

  private addPulse(amount: number) {
    this.pulse = Math.min(1.3, this.pulse + amount);
  }

  // ───────────────────────────── resize / loop / cleanup ─────────────────────────────

  private resize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.w = w;
    this.h = h;
    const aspect = w / h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.isNarrow = aspect < 0.86;
    this.camera.aspect = aspect;
    this.camera.fov = this.isNarrow ? 44 : 34;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const tan = Math.tan((this.camera.fov * DEG) / 2);
    const dH = 1.95 / tan;
    const dW = (this.isNarrow ? 1.68 : 2.15) / (tan * aspect);
    this.baseDist = Math.max(dH, dW);
    this.post.resize(w, h, dpr);
  }

  private countRemainingArils(): number {
    let n = 0;
    for (let i = 0; i < this.arilCount; i++) {
      if (this.arilState[i] === AR_IN) n++;
    }
    return n;
  }

  private emitState() {
    this.opts.onState({
      stage: this.stage,
      mode: this.mode,
      busy: this.busy,
      slicing: this.slicing,
      disintegrating: this.disintegrating,
      reducedMotion: this.reducedMotion,
      arilsRemaining: this.countRemainingArils(),
      arilsTotal: this.arilCount,
      seedsPicked: this.seedsPicked,
      cutsMade: this.cutsMade,
      chunkCount: this.chunks.length,
      maxChunks: MAX_SLICE_CHUNKS,
      customSliced: this.customSliced,
      knifeAngleDeg: this.freeKnife ? this.freeKnife.getAngleDeg() : 0,
      holdingSeed: this.seedPicker ? this.seedPicker.isHolding : false,
      soundOn: !this.sound.isMuted,
    });
  }

  private tick = (now: number) => {
    if (this.disposed || this.contextLost) return;
    this.raf = requestAnimationFrame(this.tick);
    const delta = (now - this.frameT) / 1000;
    this.frameT = now;
    const dt = clamp(Number.isFinite(delta) ? delta : 0.016, 0.0001, MAX_DT);
    this.time += dt;
    try {
      this.update(dt);
      this.frame++;
      if (!this.readySent) {
        this.readySent = true;
        this.emitState();
        this.opts.onReady();
      }
    } catch (err) {
      console.error('Anaar render error', err);
    }
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unbindEvents();
    this.clearChunks();
    this.seedPicker.dispose();
    this.freeKnife.dispose();
    this.post.dispose();
    this.floor.dispose();
    this.lattice.dispose();
    this.nebula.dispose();
    this.droplets.dispose();
    for (const d of this.disposables) {
      try {
        d.dispose();
      } catch {
        /* ignore */
      }
    }
    for (const t of this.textures) t.dispose();
    this.envTex.dispose();
    this.sound.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) this.container.removeChild(this.renderer.domElement);
  }
}
