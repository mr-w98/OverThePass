import { type MeshPhysicalMaterial, Vector4 } from 'three';

export const STABS = 6;

export interface StabUniforms {
  uStabAt: { value: Vector4[] };
  uStabWay: { value: Vector4[] };
}

export const createStabUniforms = (): StabUniforms => ({
  uStabAt: { value: Array.from({ length: STABS }, () => new Vector4()) },
  uStabWay: { value: Array.from({ length: STABS }, () => new Vector4(0, 0, 1, 0)) },
});

const VERTEX_PARS = /* glsl */ `
uniform vec4 uStabAt[${STABS}];
uniform vec4 uStabWay[${STABS}];
varying vec3 vStabSpot;
varying float vStabDeep;
`;

const VERTEX = /* glsl */ `
vStabDeep = 0.0;
for (int i = 0; i < ${STABS}; i++) {
  float give = uStabAt[i].w;
  if (give <= 0.0) continue;

  vec3 way = uStabWay[i].xyz;
  vec3 gap = transformed - uStabAt[i].xyz;
  float along = dot(gap, way);
  vec3 aside = gap - way * along;
  float range = length(aside);
  float share = exp(-range * range / 0.0011);
  float pucker = exp(-pow((range - 0.046) / 0.018, 2.0));
  float push = clamp(0.004 - along, 0.0, give) * step(-0.12, along);
  transformed += way * push * share;
  transformed -= way * push * pucker * 0.2;
  vStabDeep = max(vStabDeep, push * share);
}
vStabSpot = transformed;
#include <project_vertex>
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec4 uStabAt[${STABS}];
uniform vec4 uStabWay[${STABS}];
varying vec3 vStabSpot;
varying float vStabDeep;

float stabHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float stabNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 low = vec4(stabHash(i), stabHash(i + vec3(1.0, 0.0, 0.0)), stabHash(i + vec3(0.0, 1.0, 0.0)), stabHash(i + vec3(1.0, 1.0, 0.0)));
  vec4 high = vec4(stabHash(i + vec3(0.0, 0.0, 1.0)), stabHash(i + vec3(1.0, 0.0, 1.0)), stabHash(i + vec3(0.0, 1.0, 1.0)), stabHash(i + 1.0));
  vec4 mixed = mix(low, high, f.z);
  return mix(mix(mixed.x, mixed.y, f.x), mix(mixed.z, mixed.w, f.x), f.y);
}
`;

const FRAGMENT = /* glsl */ `
#include <lights_physical_fragment>
{
  float gore = 0.0;
  float dark = 0.0;
  float grain = stabNoise(vStabSpot * 130.0) * 0.6 + stabNoise(vStabSpot * 420.0) * 0.4;

  for (int i = 0; i < ${STABS}; i++) {
    float bled = uStabWay[i].w;
    if (bled <= 0.0) continue;

    vec3 gap = vStabSpot - uStabAt[i].xyz;
    vec3 aside = gap - uStabWay[i].xyz * dot(gap, uStabWay[i].xyz);
    float range = length(aside);
    float fall = max(-aside.y, 0.0);
    float across = length(aside.xz);
    float pool = 1.0 - smoothstep(0.008 + 0.026 * bled, 0.020 + 0.040 * bled, range + (grain - 0.5) * 0.016);
    float run = (1.0 - smoothstep(0.007, 0.013, across + (grain - 0.5) * 0.010)) * (1.0 - smoothstep(0.02 + 0.16 * bled, 0.03 + 0.2 * bled, fall)) * step(0.0, fall);
    gore = max(gore, max(pool, run));
    dark = max(dark, 1.0 - smoothstep(0.006, 0.013, range));
  }

  material.diffuseColor = mix(material.diffuseColor, vec3(0.075, 0.003, 0.003), gore * 0.9);
  material.diffuseColor *= 1.0 - 0.7 * dark;
  material.roughness = mix(material.roughness, 0.16, gore);
#ifdef USE_CLEARCOAT
  material.clearcoat = max(material.clearcoat, gore);
  material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.09, gore);
#endif
}
`;

export const pierced = (uniforms: StabUniforms) => {
  return (material: MeshPhysicalMaterial, part: number): void => {
    material.defines = { ...material.defines, CHASE: 1, HOLLOW: 1 };
    if (part !== 1) return;

    const { onBeforeCompile } = material;
    const key = material.customProgramCacheKey();

    material.onBeforeCompile = (shader, renderer): void => {
      onBeforeCompile.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_PARS}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`).replace('#include <lights_physical_fragment>', FRAGMENT);
    };
    material.customProgramCacheKey = (): string => `pierced-${key}`;
  };
};

export const clearStabs = ({ uStabAt, uStabWay }: StabUniforms): void => {
  for (let i = 0; i < STABS; i++) {
    uStabAt.value[i].w = 0;
    uStabWay.value[i].w = 0;
  }
};

