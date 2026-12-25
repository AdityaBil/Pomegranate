import * as THREE from 'three';
import type { createPithDiskTexture, createPithTexture, createRindTextures } from './textures';

export interface DissolveUniforms {
  uErode: { value: number };
  uYMin: { value: number };
  uYRange: { value: number };
}

const NOISE_GLSL = /* glsl */ `
float erHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float erNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(erHash(i + vec3(0,0,0)), erHash(i + vec3(1,0,0)), f.x),
        mix(erHash(i + vec3(0,1,0)), erHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(erHash(i + vec3(0,0,1)), erHash(i + vec3(1,0,1)), f.x),
        mix(erHash(i + vec3(0,1,1)), erHash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
`;

/** Injects a world-space erosion wave with a glowing ruby-gold cut edge into a PBR material. */
export function injectDissolve<T extends THREE.Material>(material: T, diss: DissolveUniforms): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uErode = diss.uErode;
    shader.uniforms.uYMin = diss.uYMin;
    shader.uniforms.uYRange = diss.uYRange;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vErodeWorld;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        vec4 erWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          erWp = instanceMatrix * erWp;
        #endif
        erWp = modelMatrix * erWp;
        vErodeWorld = erWp.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vErodeWorld;
        uniform float uErode;
        uniform float uYMin;
        uniform float uYRange;
        float erErodeEdge = 0.0;
        ${NOISE_GLSL}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        /* glsl */ `#include <clipping_planes_fragment>
        {
          float erH = clamp((uYRange - (vErodeWorld.y - uYMin)) / uYRange, 0.0, 1.0);
          float erN = erNoise(vErodeWorld * 3.6) * 0.6 + erNoise(vErodeWorld * 9.0) * 0.4;
          float erT = mix(erH, erN, 0.26) + 0.1 * (erN - 0.5);
          float erThresh = mix(-0.13, 1.13, uErode);
          float erField = erT - erThresh;
          if (erField < 0.0) discard;
          float erActive = smoothstep(0.001, 0.03, uErode) * (1.0 - smoothstep(0.96, 0.995, uErode));
          erErodeEdge = smoothstep(0.055, 0.0, erField) * erActive;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.46, 0.2), erErodeEdge * 0.82);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.32, 0.12) * erErodeEdge * 2.4;`,
      );
  };
  material.customProgramCacheKey = () => 'anaar-dissolve-v3';
  return material;
}

export function createDissolveUniforms(): DissolveUniforms {
  return { uErode: { value: 0 }, uYMin: { value: -0.5 }, uYRange: { value: 2.55 } };
}

export function createRindMaterial(tex: ReturnType<typeof createRindTextures>, diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshPhysicalMaterial({
      map: tex.map,
      roughnessMap: tex.roughnessMap,
      color: new THREE.Color('#ffffff'),
      roughness: 0.94,
      metalness: 0.03,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
      envMapIntensity: 0.9,
      vertexColors: true,
    }),
    diss,
  );
}

export function createSideMaterial(diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6a111a'),
      roughness: 0.68,
      metalness: 0.02,
      side: THREE.DoubleSide,
      vertexColors: true,
      envMapIntensity: 0.8,
    }),
    diss,
  );
}

export function createPithMaterial(tex: ReturnType<typeof createPithTexture>, diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshStandardMaterial({
      map: tex.map,
      color: new THREE.Color('#fff6e6'),
      roughness: 0.86,
      metalness: 0,
      bumpMap: tex.map,
      bumpScale: 0.035,
      side: THREE.DoubleSide,
      vertexColors: true,
      envMapIntensity: 0.38,
    }),
    diss,
  );
}

export function createMembraneMaterial(tex: ReturnType<typeof createPithTexture>, diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshStandardMaterial({
      map: tex.map,
      color: new THREE.Color('#f8ead1'),
      roughness: 0.72,
      metalness: 0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      vertexColors: true,
      envMapIntensity: 0.4,
      emissive: new THREE.Color('#5a3c26'),
      emissiveIntensity: 0.12,
    }),
    diss,
  );
}

export function createCutMaterial(tex: ReturnType<typeof createPithTexture>, diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshPhysicalMaterial({
      map: tex.map,
      color: new THREE.Color('#fff2da'),
      roughness: 0.3,
      metalness: 0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.16,
      side: THREE.DoubleSide,
      vertexColors: true,
      envMapIntensity: 1.25,
    }),
    diss,
  );
}

export function createCrownMaterial(diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.8,
      metalness: 0.02,
      clearcoat: 0.08,
      clearcoatRoughness: 0.7,
      side: THREE.DoubleSide,
      vertexColors: true,
      envMapIntensity: 0.55,
    }),
    diss,
  );
}

export function createPithDiskMaterial(tex: ReturnType<typeof createPithDiskTexture>, diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshPhysicalMaterial({
      map: tex,
      color: new THREE.Color('#d9c4a2'),
      roughness: 0.52,
      metalness: 0,
      clearcoat: 0.28,
      clearcoatRoughness: 0.3,
      side: THREE.DoubleSide,
      vertexColors: true,
      envMapIntensity: 0.75,
      emissive: new THREE.Color('#3a2414'),
      emissiveIntensity: 0.1,
    }),
    diss,
  );
}

export function createArilOuterMaterial(diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.11,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
      ior: 1.46,
      reflectivity: 0.65,
      sheen: 0.28,
      sheenColor: new THREE.Color('#ff3b58'),
      sheenRoughness: 0.34,
      transparent: true,
      opacity: 0.94,
      depthWrite: true,
      envMapIntensity: 1.65,
      emissive: new THREE.Color('#240006'),
      emissiveIntensity: 0.45,
    }),
    diss,
  );
}

export function createArilSeedMaterial(diss: DissolveUniforms) {
  return injectDissolve(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.55,
      metalness: 0,
      envMapIntensity: 0.3,
      emissive: new THREE.Color('#2a050b'),
      emissiveIntensity: 0.14,
    }),
    diss,
  );
}

export interface FruitMaterials {
  rind: THREE.Material;
  side: THREE.Material;
  pith: THREE.Material;
  membrane: THREE.Material;
  cut: THREE.Material;
  crown: THREE.Material;
  pithDisk: THREE.Material;
  arilOuter: THREE.MeshPhysicalMaterial;
  arilSeed: THREE.MeshStandardMaterial;
}
