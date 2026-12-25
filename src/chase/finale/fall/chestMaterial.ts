import { DoubleSide, FrontSide, type Material, MeshPhysicalMaterial, Vector2, Vector3, Vector4, type WebGLProgramParametersWithUniforms } from 'three';
import { useAtmosphere } from '../../../render/atmosphere';
import { createHunterMaterial, type HunterUniforms } from '../../creature/hunterMaterial';
import type { HunterHide } from '../../creature/library';
import type { TissueMaps } from './library';

export const STRIPS = 32;
export const BARS = 30;
export const PALMS = 24;

export interface ChestUniforms {
  uOpen: { value: Float32Array };
  uBarA: { value: Vector4[] };
  uBarB: { value: Vector3[] };
  uBars: { value: number };
  uKey: { value: Vector3 };
  uShine: { value: number };
  uHollow: { value: number };
  uRim: { value: number };
  uPulse: { value: number };
  uSeep: { value: number };
  uPalms: { value: Vector4[] };
  uPalmEnds: { value: Vector3[] };
  uPalmCount: { value: number };
}

export const createChestUniforms = (): ChestUniforms => ({
  uOpen: { value: new Float32Array(STRIPS) },
  uBarA: { value: Array.from({ length: BARS }, () => new Vector4()) },
  uBarB: { value: Array.from({ length: BARS }, () => new Vector3()) },
  uBars: { value: 0 },
  uKey: { value: new Vector3(0, 2, -5) },
  uShine: { value: 0 },
  uHollow: { value: 0 },
  uRim: { value: 0 },
  uPulse: { value: 0 },
  uSeep: { value: 0 },
  uPalms: { value: Array.from({ length: PALMS }, () => new Vector4()) },
  uPalmEnds: { value: Array.from({ length: PALMS }, () => new Vector3()) },
  uPalmCount: { value: 0 },
});

const VERTEX_PARS = /* glsl */ `
#include <common>
attribute vec3 _open;
attribute vec3 _turn;
attribute vec4 _tag;
uniform float uOpen[${STRIPS}];
varying vec4 vTag;
varying vec3 vBody;
varying float vOpened;

float openedAt() {
  int slot = int(_tag.x + 0.5);

  return slot < ${STRIPS} ? uOpen[slot] : (slot >= 64 ? uOpen[31] : 0.0);
}
`;

const VERTEX_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
float ajar = openedAt();
objectNormal = normalize(mix(objectNormal, _turn, clamp(ajar, 0.0, 1.0)));
`;

const VERTEX_PLACE = /* glsl */ `
#include <begin_vertex>
transformed += _open * ajar;
if (_tag.x < 15.5) transformed += normalize(vec3(position.x, 0.0, position.z - 0.06)) * (dot(_open, _open) * 3.6 * ajar * max(1.0 - ajar, 0.0));
vTag = _tag;
vBody = position + _open;
vOpened = ajar;
`;

const NOISE = /* glsl */ `
float bodyHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float bodyNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 low = vec4(bodyHash(i), bodyHash(i + vec3(1.0, 0.0, 0.0)), bodyHash(i + vec3(0.0, 1.0, 0.0)), bodyHash(i + vec3(1.0, 1.0, 0.0)));
  vec4 high = vec4(bodyHash(i + vec3(0.0, 0.0, 1.0)), bodyHash(i + vec3(1.0, 0.0, 1.0)), bodyHash(i + vec3(0.0, 1.0, 1.0)), bodyHash(i + 1.0));
  vec4 mixed = mix(low, high, f.z);
  return mix(mix(mixed.x, mixed.y, f.x), mix(mixed.z, mixed.w, f.x), f.y);
}

float bodyFbm(vec3 p) {
  return bodyNoise(p) * 0.54 + bodyNoise(p * 2.07 + 3.1) * 0.29 + bodyNoise(p * 4.19 + 7.7) * 0.17;
}
`;

const BARRED = /* glsl */ `
uniform vec4 uBarA[${BARS}];
uniform vec3 uBarB[${BARS}];
uniform int uBars;
uniform vec3 uKey;

float barred(vec3 p) {
  vec3 d1 = uKey - p;
  float a = dot(d1, d1);
  float open = 1.0;

  for (int i = 0; i < ${BARS}; i++) {
    if (i >= uBars) break;

    vec3 from = uBarA[i].xyz;
    vec3 d2 = uBarB[i] - from;
    vec3 r = p - from;
    float e = dot(d2, d2);
    float f = dot(d2, r);
    float c = dot(d1, r);
    float b = dot(d1, d2);
    float base = a * e - b * b;
    float s = base > 1e-7 ? clamp((b * f - c * e) / base, 0.0, 1.0) : 0.0;
    float t = clamp((b * s + f) / max(e, 1e-6), 0.0, 1.0);
    s = clamp((b * t - c) / a, 0.0, 1.0);
    float away = s * sqrt(a);
    float near = length(r + d1 * s - d2 * t);
    float wide = uBarA[i].w;
    float blur = 0.0016 + away * 0.05;
    float hit = smoothstep(wide - blur, wide + blur, near);
    open *= mix(1.0, hit, smoothstep(0.004, 0.016, away));
  }

  return open;
}
`;

const FRAGMENT_PARS = /* glsl */ `
#include <common>
varying vec4 vTag;
varying vec3 vBody;
varying float vOpened;
uniform float uShine;
uniform float uHollow;
uniform float uRim;
uniform float uPulse;
uniform float uSeep;
${NOISE}
${BARRED}
`;

const bend = (shader: WebGLProgramParametersWithUniforms, uniforms: ChestUniforms): void => {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_PARS).replace('#include <beginnormal_vertex>', VERTEX_NORMAL).replace('#include <begin_vertex>', VERTEX_PLACE);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAGMENT_PARS);
};

const SHADED = /* glsl */ `
#ifdef TISSUE_WELL
#define KEY_SHARP 160.0
#define KEY_PEAK 5.0
#else
#define KEY_SHARP 700.0
#define KEY_PEAK 30.0
#endif
#include <lights_fragment_end>
{
  vec3 keyed = cameraPosition - vViewPosition * mat3(viewMatrix);
  float shaded = barred(keyed);
#ifdef TISSUE_CORD
  shaded = max(shaded, 0.7);
#endif
#ifdef TISSUE_WELL
  float sunk = smoothstep(0.1, 0.9, vTag.z);
  shaded *= mix(1.0, 0.72, sunk);
#endif
  reflectedLight.directDiffuse *= mix(0.10, 1.0, shaded);
  reflectedLight.directSpecular *= mix(0.06, 1.0, shaded);
#ifndef CLOSE_SKIN
  {
    vec3 keyWay = uKey - keyed;
    float keySpan = dot(keyWay, keyWay);
    keyWay = normalize(keyWay);
    vec3 keyFace = normal * mat3(viewMatrix);
    vec3 keyHalf = normalize(keyWay + normalize(vViewPosition) * mat3(viewMatrix));
    float keyLit = clamp(dot(keyFace, keyWay) * 3.0, 0.0, 1.0);
    float keyLobe = max(dot(keyFace, keyHalf), 0.0);
    float slime = smoothstep(0.62, 0.12, material.roughness);
    float glance = 0.045 + 0.955 * pow(1.0 - max(dot(keyWay, keyHalf), 0.0), 5.0);
    reflectedLight.directSpecular += vec3(0.88, 0.95, 1.0) * (uShine / (0.25 + keySpan)) * shaded * keyLit * glance * (pow(keyLobe, 60.0) * 3.0 * slime + pow(keyLobe, KEY_SHARP) * KEY_PEAK * slime * slime);
  }
#endif
  float rimmed = 1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  rimmed *= rimmed * (0.45 + 0.55 * bodyNoise(vBody * 90.0));
#ifdef TISSUE_WELL
  rimmed *= 0.12;
#endif
  reflectedLight.directDiffuse += material.diffuseColor * vec3(0.74, 0.88, 1.0) * rimmed * uRim;
}
`;

const TISSUE_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
float drench = bodyFbm(vBody * 46.0 + 3.0);
float beads = bodyFbm(vBody * 420.0 + uSeep * vec3(0.0, 1.4, 0.0));
`;

const TISSUE_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
#ifdef TISSUE_WELL
  float fine = bodyNoise(vBody * 420.0) * 0.00005;
#else
  float fine = bodyNoise(vBody * 2600.0) * 0.000035 + bodyNoise(vBody * 980.0) * 0.00009;
#endif
  vec3 du = dFdx(-vViewPosition);
  vec3 dv = dFdy(-vViewPosition);
  vec3 r1 = cross(dv, normal);
  vec3 r2 = cross(normal, du);
  float det = dot(du, r1) * faceDirection;
  float seen = 1.0 - smoothstep(0.0003, 0.0012, length(du));
  vec3 lift = sign(det) * (dFdx(fine) * r1 + dFdy(fine) * r2) * seen;
  normal = normalize(abs(det) * normal - lift);
}
vec3 bodyDx = dFdx(normal);
vec3 bodyDy = dFdy(normal);
float bodySpread = min(0.4 * (dot(bodyDx, bodyDx) + dot(bodyDy, bodyDy)), 0.16);
roughnessFactor = pow(min(pow(roughnessFactor, 4.0) + bodySpread, 1.0), 0.25);
`;

const TISSUE_COAT = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
#ifdef TISSUE_BONE
material.clearcoat = 0.55 * smoothstep(0.46, 0.66, drench);
material.clearcoatRoughness = clamp(0.16 + bodySpread, 0.05, 1.0);
#else
material.clearcoat = mix(0.32, 1.0, smoothstep(0.36, 0.6, drench));
material.clearcoatRoughness = clamp(mix(0.2, 0.07, smoothstep(0.4, 0.7, drench)) + bodySpread, 0.045, 1.0);
#endif
#endif
`;

const SOAKED = /* glsl */ `
#include <lights_fragment_maps>
{
  float lost = 1.0 - uHollow;
  irradiance *= lost;
  radiance *= lost;
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= mix(0.45, 1.0, lost);
#endif
}
#ifdef TISSUE_WELL
{
  float mouth = 1.0 - smoothstep(0.08, 0.75, vTag.z);
  float dim = mix(0.05, 0.75, mouth);
  irradiance *= dim;
  radiance *= dim;
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= dim;
#endif
}
#endif
`;

const COARSE = { flesh: 1, bone: 0.8, well: 0.42 } as const;

export const createTissueMaterial = (tissue: 'flesh' | 'bone' | 'well', maps: TissueMaps, uniforms: ChestUniforms): MeshPhysicalMaterial => {
  const material = new MeshPhysicalMaterial({
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new Vector2(COARSE[tissue], COARSE[tissue]),
    roughnessMap: maps.orm,
    aoMap: maps.orm,
    roughness: 1,
    metalness: 0,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
    ior: tissue === 'bone' ? 1.5 : 1.4,
    side: tissue === 'flesh' ? DoubleSide : FrontSide,
  });
  material.defines = { ...material.defines, [`TISSUE_${tissue.toUpperCase()}`]: '', HOLLOW: '' };

  return useAtmosphere(
    material,
    (shader) => {
      bend(shader, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', TISSUE_ROUGH)
        .replace('#include <normal_fragment_maps>', TISSUE_NORMAL)
        .replace('#include <lights_physical_fragment>', TISSUE_COAT)
        .replace('#include <lights_fragment_maps>', SOAKED)
        .replace('#include <lights_fragment_end>', SHADED);
    },
    `chest-${tissue}`,
  );
};

const HIDE_GORE = /* glsl */ `
{
  float inner = gl_FrontFacing || vTag.x > 40.0 ? 0.0 : smoothstep(0.02, 0.2, vOpened);
  float across = min(vTag.z, 1.0 - vTag.z) * 0.042;
  float along = (1.0 - vTag.y) * 0.13;
  float edge = vTag.x > 40.0 ? 1.0 : min(across, along);
  float ragged = bodyFbm(vBody * 260.0) * 0.6 + bodyFbm(vBody * 900.0) * 0.4;
  float cut = smoothstep(0.0024, 0.0006, edge + (ragged - 0.5) * 0.0022) * smoothstep(0.02, 0.2, vOpened);
  float spread = smoothstep(0.018 * uSeep, 0.0, edge + (ragged - 0.45) * 0.017) * smoothstep(0.02, 0.4, vOpened);
  float runs = smoothstep(0.5, 0.66, bodyFbm(vec3(vBody.x * 190.0, vBody.y * 14.0 + uSeep * 0.7, vBody.z * 190.0))) * smoothstep(0.045, 0.004, edge) * uSeep;
  float gore = max(clamp(max(cut, max(spread, runs * 0.8)), 0.0, 1.0) * step(vTag.x, 40.0), max(inner, step(vTag.x, 40.0) * smoothstep(0.35, 0.95, vOpened) * (0.5 + 0.5 * ragged)));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.20, 0.010, 0.009), vec3(0.055, 0.003, 0.004), ragged), gore * 0.92);
  goreSkin = gore;
}
`;

export const createFrontMaterial = (body: MeshPhysicalMaterial, shared: HunterUniforms, uniforms: ChestUniforms): Material => {
  const hide = { skin: { color: body.map, normal: body.normalMap, orm: body.roughnessMap } } as unknown as HunterHide;
  const material = createHunterMaterial('body', hide, shared) as MeshPhysicalMaterial;
  material.side = DoubleSide;
  const { onBeforeCompile } = material;

  material.onBeforeCompile = (shader, renderer): void => {
    onBeforeCompile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n');
    bend(shader, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('uniform float uSeep;', 'uniform float uSeep;\nfloat goreSkin = 0.0;')
      .replace('float pressed = clamp', `${HIDE_GORE}\nfloat pressed = clamp`)
      .replace('roughnessFactor = mix(roughnessFactor, 0.10, clamp(hideBeads.z, 0.0, 1.0));', 'roughnessFactor = mix(roughnessFactor, 0.10, clamp(hideBeads.z, 0.0, 1.0));\nroughnessFactor = mix(roughnessFactor, 0.16, goreSkin);')
      .replace('#include <lights_fragment_end>', SHADED);
  };
  material.customProgramCacheKey = (): string => 'hunter-front';

  return material;
};

const GLAZE = /* glsl */ `
{
  vec3 glint = max(outgoingLight - totalDiffuse, 0.0);
  float shine = max(glint.r, max(glint.g, glint.b));
  float cover = clamp(diffuseColor.a + shine * (1.0 - diffuseColor.a) * 1.4, 0.0, 1.0);
  outgoingLight = (totalDiffuse * diffuseColor.a + glint) / max(cover, 0.02);
  diffuseColor.a = cover;
}
#include <opaque_fragment>
`;

const PEOPLE_SURFACE = /* glsl */ `
#include <map_fragment>
int kind = int(vTag.x + 0.5) - 64;
float buried = vTag.w;
float mass = bodyFbm(vBody * 60.0 + float(kind) * 3.0);
float speck = bodyFbm(vBody * 420.0);
float feel = 0.42;
float relief = 0.0;
if (kind < 3) {
  vec3 pale = mix(vec3(0.27, 0.205, 0.165), vec3(0.42, 0.34, 0.275), smoothstep(0.25, 0.75, mass));
  pale = mix(pale, vec3(0.20, 0.10, 0.12), smoothstep(0.46, 0.86, bodyFbm(vBody * 38.0 + 11.0)) * 0.5);
  float vein = smoothstep(0.86, 0.95, 1.0 - abs(bodyFbm(vBody * 74.0 + 5.0) * 2.0 - 1.0));
  pale = mix(pale, vec3(0.11, 0.075, 0.12), vein * 0.13);
  vec2 lip = vec2(vTag.y, vTag.z + 0.062);
  float mouth = 1.0 - smoothstep(0.7, 1.25, length(lip * vec2(33.0, 36.0)));
  pale = mix(pale, vec3(0.23, 0.085, 0.10), mouth * 0.75);
  vec2 socket = vec2(abs(vTag.y) - 0.032, vTag.z - 0.034);
  pale = mix(pale, vec3(0.22, 0.12, 0.15), (1.0 - smoothstep(0.35, 1.2, length(socket * vec2(38.0, 52.0)))) * 0.65);
  diffuseColor.rgb = mix(vec3(0.045, 0.006, 0.008), pale, smoothstep(0.08, 0.75, buried));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.008, 0.008), smoothstep(0.62, 0.78, bodyFbm(vBody * 64.0 + 21.0)) * 0.5);
  relief = bodyNoise(vBody * 1500.0) * 0.00011 + speck * 0.00022;
  feel = 0.38;
} else if (kind == 3) {
  float port = vTag.z;
  if (port < 0.94) discard;
  float scrape = smoothstep(0.62, 0.7, bodyFbm(vec3(vBody.xy * vec2(40.0, 240.0), vBody.z * 40.0)));
  float chip = smoothstep(0.66, 0.70, bodyFbm(vBody * 120.0 + 9.0));
  diffuseColor.rgb = mix(vec3(0.125, 0.010, 0.010), vec3(0.045, 0.042, 0.04), scrape * 0.8);
  float band = smoothstep(0.010, 0.008, abs(vTag.y * 0.13 - 0.02));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.36, 0.32), band * (1.0 - scrape));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.42, 0.38), chip * 0.8);
  relief = -chip * 0.0004 - scrape * 0.00012 + speck * 0.00003;
  feel = mix(0.18, 0.52, max(scrape, chip));
} else if (kind == 4) {
  diffuseColor.rgb = vec3(0.018, 0.018, 0.02) * (0.7 + 0.6 * mass);
  feel = 0.55;
} else if (kind == 5) {
  vec2 pane = vec2(vTag.y * 0.125, vTag.z * 0.15);
  if (max(abs(vTag.y) / 1.17, max((vTag.z - 0.115) / 0.335, (0.115 - vTag.z) / 0.395)) > 0.995) discard;

  vec2 hit = pane - vec2(-0.030, 0.026);
  float span = length(hit);
  float turned = atan(hit.y, hit.x);
  float spokes = 11.0;
  float lane = turned / 6.2832 * spokes;
  float own = bodyHash(vec3(floor(lane), 3.0, 7.0));
  float wander = (bodyNoise(vec3(span * 150.0, floor(lane) * 7.0, 1.0)) - 0.5) * 0.24;
  float side = abs(fract(lane + wander) - 0.5) * 2.0;
  float hole = 0.019 + 0.017 * own + 0.006 * side;
  if (span < hole) discard;

  float gap = (1.0 - side) * span * 6.2832 / spokes * 0.5;
  float ray = smoothstep(0.0007, 0.00015, gap) * smoothstep(0.105, 0.03, span);
  float ringAt = 0.040 + 0.019 * bodyHash(vec3(floor(lane), 9.0, 2.0));
  float ring = smoothstep(0.0008, 0.0002, abs(span - ringAt - (side - 0.5) * 0.007)) * step(0.35, own);
  float ring2 = smoothstep(0.0008, 0.0002, abs(span - ringAt * 1.65 - (side - 0.5) * 0.011)) * step(own, 0.6);
  float crack = clamp(ray + ring + ring2, 0.0, 1.0);
  float rim = smoothstep(0.0022, 0.0, span - hole);
  float powder = smoothstep(0.5, 0.75, bodyFbm(vBody * 700.0)) * smoothstep(0.028, 0.0, span - hole);
  diffuseColor.rgb = mix(vec3(0.012, 0.013, 0.015), vec3(0.40, 0.43, 0.44), clamp(crack * 0.85 + rim * 0.7 + powder * 0.35, 0.0, 1.0));
  float smear = smoothstep(0.54, 0.7, bodyFbm(vBody * 95.0 + 31.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.006, 0.006), smear * 0.8);
  relief = -crack * 0.0004;
  feel = mix(0.07, 0.4, crack);
} else {
  vec2 weft = vec2(vTag.y / 0.0021, (vTag.z * 0.0105) / 0.0016);
  float rib = abs(fract(weft.x + 0.5 * step(0.5, fract(weft.y))) - 0.5) * 2.0;
  float hem = smoothstep(0.78, 0.86, abs(vTag.z));
  float stitch = smoothstep(0.03, 0.01, abs(abs(vTag.z) - 0.7)) * step(0.35, fract(vTag.y / 0.0042));
  diffuseColor.rgb = vec3(0.050, 0.047, 0.043) * (0.45 + 0.8 * rib) * (0.7 + 0.6 * mass) * (1.0 - 0.3 * hem);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.25, 0.21), stitch * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.007, 0.007), smoothstep(0.42, 0.66, mass) * 0.75);
  relief = rib * 0.00035;
  feel = 0.6;
}
diffuseColor.rgb *= mix(0.35, 1.0, smoothstep(0.05, 0.6, buried));
`;

const PEOPLE_ROUGH = /* glsl */ `
float roughnessFactor = mix(feel, 0.2, smoothstep(0.5, 0.7, mass) * 0.6);
float drench = bodyFbm(vBody * 46.0 + 3.0);
`;

const PEOPLE_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 du = dFdx(-vViewPosition);
  vec3 dv = dFdy(-vViewPosition);
  vec3 r1 = cross(dv, normal);
  vec3 r2 = cross(normal, du);
  float det = dot(du, r1) * faceDirection;
  vec3 lift = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);
  normal = normalize(abs(det) * normal - lift);
}
float bodySpread = 0.03;
`;

const PEOPLE_COAT = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat = mix(0.25, 0.9, smoothstep(0.4, 0.62, drench)) * smoothstep(0.1, 0.5, buried);
material.clearcoatRoughness = 0.14;
#endif
`;

const PEOPLE_SOAKED = /* glsl */ `
#include <lights_fragment_maps>
{
  float dim = 0.55 * smoothstep(0.05, 0.9, buried);
  irradiance *= dim;
  radiance *= dim;
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= dim;
#endif
}
`;

export const createPeopleMaterial = (uniforms: ChestUniforms): MeshPhysicalMaterial => {
  const material = new MeshPhysicalMaterial({ roughness: 0.4, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.14, side: DoubleSide });
  material.defines = { ...material.defines, HOLLOW: '' };

  return useAtmosphere(
    material,
    (shader) => {
      bend(shader, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', PEOPLE_SURFACE)
        .replace('#include <roughnessmap_fragment>', PEOPLE_ROUGH)
        .replace('#include <normal_fragment_maps>', PEOPLE_NORMAL)
        .replace('#include <lights_physical_fragment>', PEOPLE_COAT)
        .replace('#include <lights_fragment_maps>', PEOPLE_SOAKED)
        .replace('#include <lights_fragment_end>', SHADED);
    },
    'chest-people',
  );
};

const CAUL_PARS = /* glsl */ `
uniform vec4 uPalms[${PALMS}];
uniform vec3 uPalmEnds[${PALMS}];
uniform int uPalmCount;
varying float vHeld;
`;

const CAUL_PLACE = /* glsl */ `
vHeld = 0.0;
{
  float inner = 1.0 - smoothstep(0.86, 1.0, _tag.y);
  transformed.z += inner * (1.0 - _tag.z) * 0.0045 * uPulse;
  float front = transformed.z;
  vec2 slope = vec2(0.0);

  for (int i = 0; i < ${PALMS}; i++) {
    if (i >= uPalmCount) break;

    vec3 from = uPalms[i].xyz;
    vec3 span = uPalmEnds[i] - from;
    float t = clamp(dot(transformed.xy - from.xy, span.xy) / max(dot(span.xy, span.xy), 1e-7), 0.0, 1.0);
    vec2 aside = transformed.xy - from.xy - span.xy * t;
    float wide = uPalms[i].w;
    float range = length(aside);
    float round1 = min(range / wide, 0.72);
    float drop = wide * (1.0 - sqrt(1.0 - round1 * round1)) + max(range - wide * 0.72, 0.0) * 1.04;
    float dome = from.z + span.z * t - wide + drop;
    float over = front - dome;
    if (over <= -0.004) continue;

    float blend = clamp(0.5 + 0.5 * over / 0.004, 0.0, 1.0);
    float held = mix(front, dome, blend) - 0.004 * blend * (1.0 - blend);
    slope = mix(slope, aside / max(range, 1e-5) * min(range / wide, 1.0), blend);
    vHeld = max(vHeld, blend * (1.0 - smoothstep(0.55, 1.05, range / wide)));
    front = held;
  }

  float moved = (transformed.z - front) * inner;
  transformed.z -= moved;
  objectNormal = normalize(mix(objectNormal, vec3(slope * 1.15, -1.0), smoothstep(0.0005, 0.004, moved)));
#ifndef FLAT_SHADED
  vNormal = normalize(normalMatrix * objectNormal);
#endif
}
`;

const CAUL_SURFACE = /* glsl */ `
#include <map_fragment>
vec4 caulOrm = texture2D(roughnessMap, vMapUv);
diffuseColor.a = caulOrm.b;
diffuseColor.a = mix(diffuseColor.a, 0.94, smoothstep(0.1, 0.8, vHeld));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.040, 0.036), vHeld * 0.8);
`;

const CAUL_ROUGH = /* glsl */ `
float roughnessFactor = caulOrm.g;
float drench = bodyFbm(vBody * 40.0);
`;

const CAUL_COAT = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat = 1.0;
material.clearcoatRoughness = clamp(mix(0.16, 0.06, smoothstep(0.35, 0.65, drench)) + bodySpread, 0.045, 1.0);
#endif
`;

export const createCaulMaterial = (maps: TissueMaps, uniforms: ChestUniforms): MeshPhysicalMaterial => {
  const material = new MeshPhysicalMaterial({
    map: maps.color,
    normalMap: maps.normal,
    roughnessMap: maps.orm,
    aoMap: maps.orm,
    roughness: 1,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    transparent: true,
    side: FrontSide,
  });
  material.defines = { ...material.defines, TISSUE_WELL: '', HOLLOW: '' };

  return useAtmosphere(
    material,
    (shader) => {
      bend(shader, uniforms);
      shader.vertexShader = shader.vertexShader.replace('varying vec4 vTag;', `varying vec4 vTag;\nuniform float uPulse;\n${CAUL_PARS}`).replace('#include <morphtarget_vertex>', `${CAUL_PLACE}\n#include <morphtarget_vertex>`);
      shader.fragmentShader = shader.fragmentShader
        .replace('uniform float uSeep;', 'uniform float uSeep;\nvarying float vHeld;')
        .replace('#include <map_fragment>', CAUL_SURFACE)
        .replace('#include <roughnessmap_fragment>', CAUL_ROUGH)
        .replace('#include <normal_fragment_maps>', TISSUE_NORMAL)
        .replace('#include <lights_physical_fragment>', CAUL_COAT)
        .replace('#include <lights_fragment_end>', SHADED.replace('float sunk = smoothstep(0.1, 0.9, vTag.z);', 'float sunk = smoothstep(0.55, 0.97, vTag.y);'))
        .replace('#include <opaque_fragment>', GLAZE);
    },
    'chest-caul',
  );
};

const CORD_VERTEX = /* glsl */ `
#include <common>
attribute vec3 cord;
varying vec4 vTag;
varying vec3 vBody;
varying float vOpened;
`;

const CORD_PLACE = /* glsl */ `
#include <begin_vertex>
vTag = vec4(cord, 0.0);
vBody = vec3(cord.x * 3.1, cord.y * 0.02, cord.z * 0.01);
vOpened = 1.0;
`;

const CORD_SURFACE = /* glsl */ `
#include <map_fragment>
float cordPale = bodyFbm(vec3(vTag.x * 7.3, vTag.y * 2.6, 0.0)) * 0.7 + bodyNoise(vec3(vTag.x * 3.1, vTag.y * 60.0, vTag.z * 5.0)) * 0.3;
diffuseColor.rgb = mix(vec3(0.15, 0.018, 0.017), vec3(0.42, 0.25, 0.19), smoothstep(0.36, 0.7, cordPale));
float drench = bodyFbm(vec3(vTag.x, vTag.y * 14.0, 2.0));
float bodySpread = 0.02;
`;

export const createCordMaterial = (uniforms: ChestUniforms): MeshPhysicalMaterial => {
  const material = new MeshPhysicalMaterial({ roughness: 0.24, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 });
  material.defines = { ...material.defines, TISSUE_CORD: '', HOLLOW: '' };

  return useAtmosphere(
    material,
    (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', CORD_VERTEX).replace('#include <begin_vertex>', CORD_PLACE);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', FRAGMENT_PARS)
        .replace('#include <map_fragment>', CORD_SURFACE)
        .replace('#include <lights_physical_fragment>', TISSUE_COAT)
        .replace('#include <lights_fragment_maps>', SOAKED)
        .replace('#include <lights_fragment_end>', SHADED);
    },
    'chest-cord',
  );
};
