import { DoubleSide, FrontSide, type Material, MeshPhysicalMaterial, MeshStandardMaterial, Vector2, Vector3 } from 'three';
import { useAtmosphere } from '../../render/atmosphere';
import type { Hide, HunterHide, HunterPart } from './library';

export interface HunterUniforms {
  uWet: { value: number };
  uClock: { value: number };
  uRunOff: { value: number };
  uPress: { value: number };
  uShroud: { value: number };
  uFloor: { value: number };
  uGlimAt: { value: Vector3 };
  uGlimColor: { value: Vector3 };
}

export const NO_FLOOR = -1e4;

export const createHunterUniforms = (): HunterUniforms => ({
  uWet: { value: 1 },
  uClock: { value: 0 },
  uRunOff: { value: 0 },
  uPress: { value: 0 },
  uShroud: { value: 1 },
  uFloor: { value: NO_FLOOR },
  uGlimAt: { value: new Vector3() },
  uGlimColor: { value: new Vector3() },
});

const COVER: Record<HunterPart, Hide> = {
  body: 'skin',
  hands: 'hands',
  face: 'face',
  mouth: 'mouth',
  eyes: 'mouth',
  hair: 'gear',
  rags: 'gear',
  straps: 'gear',
  far: 'gear',
};

const FLESH = new Set<HunterPart>(['body', 'hands', 'face']);
const SPAN: Partial<Record<HunterPart, readonly [number, number]>> = {
  body: [1.036, 1.973],
  hands: [0.343, 0.521],
  face: [0.342, 1.299],
};
const TWO_SIDED = new Set<HunterPart>(['hair', 'rags', 'straps', 'face', 'mouth', 'far']);

const VERTEX_PARS = /* glsl */ `
#include <common>
attribute vec3 _mask;
varying vec3 vBind;
varying vec3 vMask;
`;

const VERTEX_BEGIN = /* glsl */ `
#include <begin_vertex>
vBind = position;
vMask = _mask;
`;

const PARS = /* glsl */ `
#include <common>
uniform float uWet;
uniform float uClock;
uniform float uRunOff;
uniform float uPress;
uniform float uShroud;
uniform float uFloor;
uniform vec3 uGlimAt;
uniform vec3 uGlimColor;
varying vec3 vBind;
varying vec3 vMask;

float hideHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float hideNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hideHash(i), hideHash(i + vec2(1.0, 0.0)), f.x), mix(hideHash(i + vec2(0.0, 1.0)), hideHash(i + vec2(1.0)), f.x), f.y);
}

vec3 hideCrease(vec2 metres, float scale) {
  vec2 at = metres * scale + 0.6 * vec2(hideNoise(metres * scale * 0.37), hideNoise(metres.yx * scale * 0.37 + 5.0));
  const float GAP = 0.18;
  float here = hideNoise(at) * 0.6 + abs(hideNoise(at * 1.9 + 3.0) * 2.0 - 1.0) * 0.4;
  float right = hideNoise(at + vec2(GAP, 0.0)) * 0.6 + abs(hideNoise((at + vec2(GAP, 0.0)) * 1.9 + 3.0) * 2.0 - 1.0) * 0.4;
  float above = hideNoise(at + vec2(0.0, GAP)) * 0.6 + abs(hideNoise((at + vec2(0.0, GAP)) * 1.9 + 3.0) * 2.0 - 1.0) * 0.4;
  float footprint = max(length(dFdx(metres)), length(dFdy(metres))) * scale;
  return vec3(vec2(here - right, here - above) / GAP, here - 0.45) * (1.0 - smoothstep(0.22, 0.6, footprint));
}

vec4 hideBead(vec2 metres, float size, float seed, float shown) {
  vec2 cell = metres / size;
  vec2 id = floor(cell);
  float phase = uClock * 0.06 + hideHash(id + seed) * 17.0;
  float cycle = floor(phase);
  float age = fract(phase);
  vec2 pick = vec2(hideHash(id + seed + cycle * 1.7), hideHash(id.yx + seed * 2.0 + cycle * 2.3));
  float radius = mix(0.09, 0.27, pick.x * pick.x) * smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.8, 1.0, age));
  vec2 offset = fract(cell) - (0.32 + 0.36 * pick.yx);
  offset.y *= mix(1.0, 0.72, pick.y);
  float reach = length(offset) / max(radius, 0.001);
  float inside = 1.0 - smoothstep(0.78, 1.0, reach);
  float shade = (1.0 - smoothstep(0.9, 1.35, reach)) * (1.0 - inside);
  float present = step(hideHash(id * 1.3 + seed + 9.0 + cycle), shown);
  float footprint = max(length(dFdx(metres)), length(dFdy(metres))) / size;
  return vec4(offset / max(radius, 0.001) * inside, inside, shade) * present * (1.0 - smoothstep(0.14, 0.34, footprint));
}
`;

const SURFACE = /* glsl */ `
#include <map_fragment>
vec3 hideUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
vec3 hideWay = normalize(vNormal);
if (!gl_FrontFacing) hideWay = -hideWay;
float hideFacing = dot(hideWay, hideUp);
vec4 hideOrm = texture2D(roughnessMap, vRoughnessMapUv);
#ifdef HUNTER_HAIR
{
  vec2 strand = vRoughnessMapUv * vec2(textureSize(roughnessMap, 0));
  float blur = max(length(dFdx(strand)), length(dFdy(strand)));
  if (hideOrm.g < mix(0.46, 0.14, smoothstep(0.8, 5.0, blur))) discard;
}
#endif
vec2 hideAround = vec2(atan(vBind.x, -vBind.z - 0.02) * 0.12 + vBind.z * 0.35, vBind.y);
float hideFoot = max(length(dFdx(hideAround)), length(dFdy(hideAround)));
float hideClose = 1.0 - smoothstep(0.0010, 0.0036, hideFoot);
float hideSheet = hideNoise(vec2(hideAround.x * 60.0, hideAround.y * 9.0 + uRunOff * 0.9)) * 0.6 + hideNoise(vec2(hideAround.x * 170.0, hideAround.y * 22.0 + uRunOff * 1.7)) * 0.4;
float hideFilm = uWet * smoothstep(0.34, 0.78, hideSheet + 0.2 * hideFacing) * hideOrm.r;
float hideWarp = (hideNoise(vBind.xy * 60.0 + vBind.z * 21.0) - 0.5) * 0.010;
float hideLane = (hideAround.x + hideWarp) * 88.0;
float hideSeed = hideHash(vec2(floor(hideLane), 7.0));
float hideTrack = fract(hideLane) - 0.5;
float hideFall = fract((hideAround.y * 6.0 + uRunOff * (0.4 + hideSeed)) * 0.42 + hideSeed * 31.0);
float hideRun = exp(-hideTrack * hideTrack * 70.0) * smoothstep(0.0, 0.06, hideFall) * (1.0 - smoothstep(0.3, 0.95, hideFall)) * step(0.55, hideSeed) * hideClose * uWet;
vec4 hideBeads = vec4(0.0);
vec3 hideWorn = vec3(0.0);
float slick = clamp(vMask.y, 0.0, 1.0);
#if defined(HUNTER_BODY) || defined(HUNTER_HANDS) || defined(HUNTER_FACE)
vec3 hideAcross = dFdx(vViewPosition);
vec3 hideDown = dFdy(vViewPosition);
vec2 hideU = dFdx(vMapUv);
vec2 hideV = dFdy(vMapUv);
float hideScale = sqrt(length(cross(hideAcross, hideDown)) / max(abs(hideU.x * hideV.y - hideU.y * hideV.x), 1e-14));
vec2 hideFlat = vMapUv * (hideScale * hideScale < HIDE_DENSE * HIDE_COARSE ? HIDE_DENSE : HIDE_COARSE);
hideBeads = hideBead(hideFlat, 0.0052, 3.0, 0.46) + hideBead(hideFlat + 0.017, 0.0027, 11.0, 0.5) * 0.8;
#ifndef HUNTER_FACE
if (hideClose > 0.0) hideWorn = (hideCrease(hideFlat, 130.0) + hideCrease(hideFlat + 0.31, 430.0) * 0.8) * hideClose;
#endif
hideBeads *= uWet * smoothstep(-0.75, 0.0, hideFacing) * (1.0 - clamp(hideRun * 1.6, 0.0, 1.0)) * (1.0 - slick);
#else
hideRun *= 0.3;
#endif
#if defined(HUNTER_MOUTH) || defined(HUNTER_EYES)
hideRun = 0.0;
hideFilm = 0.0;
#endif
diffuseColor.rgb *= 1.0 - 0.18 * clamp(hideFilm * 0.5 + hideRun, 0.0, 1.0);
diffuseColor.rgb *= 1.0 - 0.16 * hideBeads.w;
diffuseColor.rgb *= 1.0 + 0.55 * hideWorn.z;
float pressed = clamp(vMask.z, 0.0, 1.0) * uPress;
{
  float grey = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.93, 0.82) * (0.16 + 0.85 * grey), pressed * 0.7);
}
`;

const ROUGHNESS = /* glsl */ `
#ifdef HUNTER_HAIR
float roughnessFactor = 0.36;
#else
float roughnessFactor = roughness * hideOrm.g;
#endif
#if defined(HUNTER_BODY) || defined(HUNTER_HANDS) || defined(HUNTER_FACE)
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.36), clamp(hideFilm * 0.6 + hideRun, 0.0, 1.0));
#elif defined(HUNTER_HAIR) || defined(HUNTER_RAGS) || defined(HUNTER_STRAPS)
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.30), clamp(hideFilm * 0.7 + hideRun, 0.0, 1.0));
#endif
roughnessFactor = clamp(roughnessFactor - 0.35 * hideWorn.z, 0.08, 1.0);
roughnessFactor = mix(roughnessFactor, 0.10, clamp(hideBeads.z, 0.0, 1.0));
`;

const METAL = /* glsl */ `
#ifdef HUNTER_HAIR
float metalnessFactor = 0.0;
#else
float metalnessFactor = metalness * hideOrm.b;
#endif
`;

const NORMAL = /* glsl */ `
vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
mapN.xy *= normalScale;
vec3 hideFine = mapN;
mapN.xy *= 1.0 - 0.7 * clamp(hideBeads.z, 0.0, 1.0);
mapN.xy *= 1.0 - 0.35 * pressed;
normal = normalize(tbn * mapN);
{
  vec3 runAlong = normalize(cross(hideUp, hideWay) + vec3(1e-4));
  normal = normalize(normal + (tbn[0] * hideWorn.x + tbn[1] * hideWorn.y) * 0.22);
  normal = normalize(normal + (tbn[0] * hideBeads.x + tbn[1] * hideBeads.y) * 0.75 + runAlong * hideTrack * hideRun * 2.2);
}
vec3 hideDx = dFdx(normal);
vec3 hideDy = dFdy(normal);
float hideSpread = min(0.45 * (dot(hideDx, hideDx) + dot(hideDy, hideDy)), 0.18);
roughnessFactor = pow(min(pow(roughnessFactor, 4.0) + hideSpread, 1.0), 0.25);
`;

const COAT_NORMAL = /* glsl */ `
#ifdef USE_CLEARCOAT
{
  vec3 film = hideFine;
  film.xy *= mix(0.45, 0.8, slick);
  clearcoatNormal = normalize(tbn * film);
  vec3 runAlong = normalize(cross(hideUp, hideWay) + vec3(1e-4));
  clearcoatNormal = normalize(clearcoatNormal + (tbn[0] * hideBeads.x + tbn[1] * hideBeads.y) * 0.9 + runAlong * hideTrack * hideRun * 3.0);
#ifdef HUNTER_EYES
  clearcoatNormal = normalize(vNormal);
#endif
}
#endif
`;

const PHYSICAL = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
#if defined(HUNTER_EYES)
material.clearcoat = 1.0;
material.clearcoatRoughness = 0.045;
#elif defined(HUNTER_MOUTH)
material.clearcoat = clamp(slick * mix(0.35, 1.0, smoothstep(0.36, 0.16, hideOrm.g)) * hideOrm.r, 0.0, 1.0);
material.clearcoatRoughness = clamp(mix(0.26, 0.08, smoothstep(0.36, 0.16, hideOrm.g)) + hideSpread, 0.05, 1.0);
#elif defined(HUNTER_BODY) || defined(HUNTER_HANDS) || defined(HUNTER_FACE)
material.clearcoat = clamp(uWet * 0.10 + hideFilm * 0.32 + hideRun * 0.7 + hideBeads.z * 0.9 + slick * 0.75, 0.0, 1.0) * mix(0.3, 1.0, hideOrm.r);
material.clearcoatRoughness = clamp(mix(0.24, 0.10, max(slick, clamp(hideRun, 0.0, 1.0))) + hideSpread, 0.05, 1.0);
#else
material.clearcoat = clamp(uWet * 0.12 + hideFilm * 0.4 + hideRun * 0.7, 0.0, 1.0) * hideOrm.r;
material.clearcoatRoughness = clamp(0.2 + hideSpread, 0.05, 1.0);
#endif
#endif
`;

const LAMP = /* glsl */ `
#include <lights_fragment_begin>
#if defined(HUNTER_BODY) || defined(HUNTER_HANDS) || defined(HUNTER_FACE)
float thinness = clamp(vMask.x, 0.0, 1.0);
const float FLESH = 1.0;
#else
float thinness = clamp(vMask.x, 0.0, 1.0) * 0.5;
const float FLESH = 0.0;
#endif
{
  vec3 glimGap = (viewMatrix * vec4(uGlimAt, 1.0)).xyz - geometryPosition;
  float glimSpan = dot(glimGap, glimGap);
  IncidentLight glim;
  glim.direction = glimGap * inversesqrt(max(glimSpan, 1e-4));
  glim.color = uGlimColor / (0.12 + glimSpan);
  glim.visible = true;
  RE_Direct(glim, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float turned = dot(geometryNormal, glim.direction);
  float bleed = smoothstep(-0.35, 0.25, turned) * (1.0 - smoothstep(0.0, 0.55, turned));
  reflectedLight.directDiffuse += glim.color * material.diffuseContribution * FLESH * bleed * vec3(0.115, 0.036, 0.024);
  reflectedLight.directDiffuse += glim.color * clamp(-turned * 0.8 + 0.2, 0.0, 1.0) * thinness * vec3(0.30, 0.07, 0.04) * (0.2 + material.diffuseContribution);
#ifdef HUNTER_EYES
  {
    float glint = pow(max(dot(glim.direction, geometryViewDir), 0.0), 6.0) * smoothstep(0.45, 0.95, dot(normalize(vNormal), geometryViewDir));
    reflectedLight.directSpecular += vec3(1.0, 0.74, 0.5) * uGlimColor * glint * uShroud * 1.5 * smoothstep(0.62, 0.30, vMask.x);
  }
#endif

#ifdef CHASE
  vec3 hideSpot = cameraPosition - vViewPosition * mat3(viewMatrix);
  vec3 tailGap = uTail.xyz - hideSpot;
  vec3 tailWay = normalize((viewMatrix * vec4(tailGap, 0.0)).xyz);
  float tailSpan = dot(tailGap, tailGap);
  float tailAhead = smoothstep(-0.2, 0.6, dot(-tailGap, uTailAim) * inversesqrt(max(tailSpan, 1e-3)));
#ifdef HUNTER_EYES
  {
    float back = max(dot(tailWay, geometryViewDir), 0.0);
    float glare = smoothstep(0.55, 0.95, dot(normalize(vNormal), geometryViewDir));
    float shine = smoothstep(2.0, 14.0, tailSpan) * (1.0 - smoothstep(64.0, 100.0, tailSpan)) * pow(back, 24.0) * glare * tailAhead;
    reflectedLight.directSpecular += vec3(1.0, 0.32, 0.16) * shine * uTail.w * 2.2 / (1.0 + tailSpan * 0.012) * smoothstep(0.62, 0.30, vMask.x + 0.0);
  }
#endif
#endif
}
`;

const SHADE = /* glsl */ `
#include <lights_fragment_maps>
#ifdef CHASE
{
  float away = length(vViewPosition);
  float veil = uShroud * smoothstep(1.1, 3.2, away);
  float rim = 1.0 - clamp(abs(dot(normalize(vNormal), geometryViewDir)), 0.0, 1.0);
  float ghost = rim * rim * rim * (1.0 - smoothstep(5.0, 11.0, away)) * smoothstep(-0.5, 0.6, hideFacing);
  float dim = mix(1.0, 0.16 + 0.5 * ghost, veil);
  irradiance *= dim;
  radiance *= dim;
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= mix(1.0, 0.22 + 0.6 * ghost, veil);
#endif
}
#endif
`;

const FAR_PARS = /* glsl */ `
#include <common>
uniform float uShroud;
varying vec3 vMask;
`;

const FAR_LAMP = /* glsl */ `
#include <lights_fragment_begin>
#ifdef CHASE
{
  vec3 hideSpot = cameraPosition - vViewPosition * mat3(viewMatrix);
  vec3 tailGap = uTail.xyz - hideSpot;
  vec3 tailWay = normalize((viewMatrix * vec4(tailGap, 0.0)).xyz);
  float tailSpan = dot(tailGap, tailGap);
  float tailAhead = smoothstep(-0.2, 0.6, dot(-tailGap, uTailAim) * inversesqrt(max(tailSpan, 1e-3)));
  float back = max(dot(tailWay, geometryViewDir), 0.0);
  reflectedLight.directSpecular += vec3(1.0, 0.32, 0.16) * smoothstep(0.5, 1.0, vMask.x) * pow(back, 24.0) * (1.0 - smoothstep(64.0, 100.0, tailSpan)) * tailAhead * uTail.w * 2.2 / (1.0 + tailSpan * 0.012);
}
#endif
`;

const FAR_SHADE = /* glsl */ `
#include <lights_fragment_maps>
#ifdef CHASE
{
  float dim = mix(1.0, 0.16, uShroud * smoothstep(1.1, 3.2, length(vViewPosition)));
  irradiance *= dim;
  radiance *= dim;
}
#endif
`;

const patchFor = (shared: HunterUniforms) => {
  return (shader: { uniforms: object; vertexShader: string; fragmentShader: string }): void => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_PARS).replace('#include <begin_vertex>', VERTEX_BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', PARS)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <metalnessmap_fragment>', METAL)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <clearcoat_normal_fragment_maps>', COAT_NORMAL)
      .replace('#include <lights_physical_fragment>', PHYSICAL)
      .replace('#include <lights_fragment_begin>', LAMP)
      .replace('#include <lights_fragment_maps>', SHADE);
  };
};

const farPatch = (shared: HunterUniforms) => {
  return (shader: { uniforms: object; vertexShader: string; fragmentShader: string }): void => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 _mask;\nvarying vec3 vMask;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMask = _mask;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FAR_PARS)
      .replace('#include <lights_fragment_begin>', FAR_LAMP)
      .replace('#include <lights_fragment_maps>', FAR_SHADE);
  };
};

export const createHunterMaterial = (part: HunterPart, hide: HunterHide, shared: HunterUniforms): Material => {
  const maps = hide[COVER[part]];
  const side = TWO_SIDED.has(part) ? DoubleSide : FrontSide;

  if (part === 'far') {
    const plain = new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0, side });
    plain.defines = { ...plain.defines, HUNTER_FAR: '' };

    return useAtmosphere(plain, farPatch(shared), 'hunter-far');
  }

  const material = new MeshPhysicalMaterial({
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new Vector2(1, 1),
    roughnessMap: maps.orm,
    metalnessMap: maps.orm,
    aoMap: maps.orm,
    roughness: 1,
    metalness: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.2,
    ior: FLESH.has(part) ? 1.4 : 1.5,
    side,
  });
  const [dense, coarse] = SPAN[part] ?? [1, 1];
  material.defines = { ...material.defines, [`HUNTER_${part.toUpperCase()}`]: '', HIDE_DENSE: dense.toFixed(3), HIDE_COARSE: coarse.toFixed(3) };

  return useAtmosphere(material, patchFor(shared), 'hunter');
};
