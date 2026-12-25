import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const FisheyeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0.085 },
    uAberration: { value: 0.0022 },
    uVignette: { value: 0.66 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uAberration;
    uniform float uVignette;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 suv = 0.5 + c * (1.0 + uStrength * (0.62 + 1.45 * r2));
      vec2 dir = c / max(length(c), 1e-4);
      float ca = uAberration * (0.28 + r2 * 3.6);
      vec2 uvR = clamp(suv + dir * ca, 0.001, 0.999);
      vec2 uvG = clamp(suv, 0.001, 0.999);
      vec2 uvB = clamp(suv - dir * ca, 0.001, 0.999);
      vec3 col;
      col.r = texture2D(tDiffuse, uvR).r;
      col.g = texture2D(tDiffuse, uvG).g;
      col.b = texture2D(tDiffuse, uvB).b;
      // faint amber fringe, kept at the far edges only
      float fringe = smoothstep(0.08, 0.42, r2);
      col.r = max(col.r, texture2D(tDiffuse, clamp(suv + dir * ca * 2.1, 0.001, 0.999)).r * (0.78 + 0.22 * fringe));
      // dark anamorphic vignette
      float vig = smoothstep(1.04, 0.3, length(c * vec2(1.04, 1.26)));
      col *= mix(uVignette, 1.0, vig);
      float alpha = texture2D(tDiffuse, uvG).a;
      gl_FragColor = vec4(col, alpha);
    }
  `,
};

/** Post pipeline: scene → barrel fisheye + radial chromatic aberration → output encoding. */
export class PostFX {
  readonly composer: EffectComposer;
  readonly fisheye: ShaderPass;
  private readonly renderPass: RenderPass;
  private readonly output: OutputPass;
  private lastStrength = 0.085;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, lowPower: boolean) {
    const dpr = renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)), {
      type: THREE.HalfFloatType,
      samples: lowPower ? 0 : 4,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.fisheye = new ShaderPass(FisheyeShader);
    this.output = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.fisheye);
    this.composer.addPass(this.output);
  }

  /**
   * Maps screen-space pointer NDC (nx, ny) ∈ [-1, 1]² back to the undistorted
   * camera-space NDC that FisheyeShader sampled when rendering that pixel.
   * Exact closed-form match for: suv = 0.5 + c * (1 + uStrength * (0.62 + 1.45 * r2)).
   */
  unwarpNdc(nx: number, ny: number, out = new THREE.Vector2()): THREE.Vector2 {
    const cx = nx * 0.5;
    const cy = ny * 0.5;
    const r2 = cx * cx + cy * cy;
    const scale = 1 + this.lastStrength * (0.62 + 1.45 * r2);
    return out.set(nx * scale, ny * scale);
  }

  get strength() {
    return this.lastStrength;
  }

  resize(w: number, h: number, dpr: number) {
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
  }

  render(dt: number, pulse: number) {
    const u = this.fisheye.uniforms;
    const s = 0.085 + pulse * 0.29;
    this.lastStrength = s;
    u.uStrength.value = s;
    u.uAberration.value = 0.0021 + pulse * 0.036;
    u.uVignette.value = 0.66 - Math.min(0.1, pulse * 0.14);
    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
    this.renderPass.dispose();
    this.fisheye.dispose();
    this.output.dispose();
  }
}
