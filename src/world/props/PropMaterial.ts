import { MeshStandardMaterial, Vector4 } from 'three';
import { DITHER, frameIndex, useAtmosphere } from '../../render/atmosphere';
import type { PropTextures } from './PropLibrary';

const VERTEX_PARS = /* glsl */ `
attribute vec4 aPropUv;
attribute vec4 aTint;
attribute vec4 aSurface;
varying vec2 vPropUv;
varying vec4 vTint;
varying vec4 vSurface;
varying vec2 vPlace;
flat varying vec4 vLook;
flat varying float vLayer;
flat varying float vShown;
uniform float uCutHeight;
`;

const VERTEX_LOOK = /* glsl */ `
vColor = vec4(1.0);
vec4 propLook = getBatchingColor(getIndirectIndex(gl_DrawID));
float propPart = floor(propLook.r / 10.0 + 0.5);
propLook.r -= propPart * 10.0;
float propStep = floor(propLook.g / 10.0 + 0.5);
float propGhost = floor(propLook.b / 10.0 + 0.5);
propLook.gb -= vec2(propStep, propGhost) * 10.0;
vShown = propStep < 0.5 ? 1.0 : propStep / 64.0 * (1.0 - 2.0 * propGhost);
vLook = vec4(propLook.rgb, floor(propLook.a / 4.0));
`;

const VERTEX_MAIN = /* glsl */ `
vec3 transformed = position;
float propScale = length(batchingMatrix[1].xyz);
float propHeight = transformed.y * propScale;

if (propPart > 0.5) {
  bool gone = propPart < 1.5 ? propHeight < uCutHeight : propHeight > uCutHeight;
  if (gone) transformed.yz = vec2(uCutHeight / propScale, 0.0);
}

vPropUv = aPropUv.xy * 16.0;
vTint = vec4(aTint.rgb * 1.6 * mod(propLook.a, 4.0), aTint.a);
float propKind = floor(aSurface.x + 0.5);
float propPaintable = step(32.0, propKind);
propKind -= propPaintable * 32.0;
vTint.rgb *= mix(vec3(1.0), propLook.rgb, propPaintable);
if (propKind > 19.5 && propKind < 20.5) vTint = aTint * 1.6;
vLayer = propKind;
vSurface = vec4(aSurface.yzw / vec3(127.0, 255.0, 255.0), aPropUv.w * aPropUv.w * 2.5);
vPlace = vec2(propHeight, aPropUv.z);
`;

const FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2DArray uPropColor;
uniform highp sampler2DArray uPropDetail;
uniform sampler2D uPropAtlas;
uniform sampler2D uPropGloss;
uniform float uPropWarm;
uniform float uGloom;
uniform vec4 uBeam;
varying vec2 vPropUv;
varying vec4 vTint;
varying vec4 vSurface;
varying vec2 vPlace;
flat varying vec4 vLook;
flat varying float vLayer;
flat varying float vShown;
${DITHER}

const float FINE = 1.0 / 1024.0;

float propHash(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

vec2 townRegion(vec2 uv, float code) {
  float i = mod(code, 6.0);
  vec2 corner = i < 3.5 ? vec2(1012.0 + mod(i, 2.0) * 518.0, 1060.0 + floor(i * 0.5) * 210.0) : vec2((i - 4.0) * 500.0, 1330.0);

  return vec2((corner.x + uv.x * 510.0) / 2048.0, 1.0 - (corner.y + (1.0 - uv.y) * 200.0) / 2048.0);
}

vec2 digitRegion(vec2 uv, float code) {
  float wide = code < 9.5 ? 1.0 : (code < 99.5 ? 2.0 : 3.0);
  float cell = uv.x - 1.5 + wide * 0.5;
  float place = floor(cell);
  float digit = 10.0;

  if (place >= 0.0 && place < wide) digit = mod(floor(code / pow(10.0, wide - 1.0 - place) + 0.001), 10.0);

  float inner = clamp(fract(cell), 0.03, 0.97);

  return vec2((816.0 + (digit + inner) * 72.0) / 2048.0, 1.0 - (1544.0 + (1.0 - clamp(uv.y, 0.0, 1.0)) * 152.0) / 2048.0);
}

vec3 roomColor(vec2 pane, vec2 size, float seed, vec3 ray, float lit, out float glow) {
  vec3 room = vec3(max(size.x, 2.3) * 0.5, size.y + 0.4, 2.9);
  vec3 start = vec3((pane.x - 0.5) * size.x, pane.y * size.y, 0.0);
  ray.z = max(ray.z, 0.02);
  float side = abs(ray.x) < 1e-4 ? 1e3 : ((ray.x > 0.0 ? room.x : -room.x) - start.x) / ray.x;
  float level = abs(ray.y) < 1e-4 ? 1e3 : ((ray.y > 0.0 ? room.y : -0.95) - start.y) / ray.y;
  float back = room.z / ray.z;
  float reach = min(back, min(side, level));
  vec3 hit = start + ray * reach;
  float kind = floor(propHash(seed * 7.3 + 1.0) * 4.0);
  vec2 wall = vec2(clamp(hit.x / room.x * 0.5 + 0.5, 0.02, 0.98), clamp((hit.y + 0.95) / (room.y + 0.95), 0.02, 0.98));
  vec3 paint = textureLod(uPropAtlas, vec2((1112.0 + (kind + wall.x) * 112.0) / 2048.0, 1.0 - (1848.0 + (1.0 - wall.y) * 200.0) / 2048.0), 2.0).rgb;
  vec3 color = reach == back ? paint : (reach == side ? vec3(0.24, 0.225, 0.195) : (ray.y > 0.0 ? vec3(0.4, 0.37, 0.31) : vec3(0.09, 0.062, 0.042)));
  vec3 bulb = vec3(0.0, room.y - 0.35, room.z * 0.55);
  float near = 1.0 / (0.55 + dot(hit - bulb, hit - bulb));
  float day = exp(-hit.z * 0.85) * 0.17 + 0.012;
  glow = lit;

  return color * (uAmbientSky * day + vec3(1.0, 0.56, 0.23) * near * 2.6 * lit);
}
`;

const MAP = /* glsl */ `
if (dissolved(vShown)) discard;

vec3 propUp = inverseTransformDirection(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), viewMatrix);
vec3 propPosition = vStormPosition;
vec3 propRay = normalize(propPosition - cameraPosition);
float propRange = length(propPosition - cameraPosition);
float propLayer = floor(vLayer + 0.5);
bool propFlat = propLayer < 0.5 || (propLayer > 20.5 && propLayer < 22.5);
bool propPane = propLayer > 19.5 && propLayer < 20.5;
bool propCoat = propLayer > 22.5 && propLayer < 23.5;
bool propShield = propLayer > 23.5;
vec2 propDx = dFdx(vPropUv);
vec2 propDy = dFdy(vPropUv);
vec4 propColor;
vec3 propDetail = vec3(0.5, 0.5, 0.9);
float propPlain = propFlat || propLayer > 19.5 ? 0.0 : 1.0;
float propSoil = 0.0;
float propRust = 0.0;
float propSky = 1.0;
float propGrain = sqrt(max(dot(propDx, propDx), dot(propDy, propDy))) * 1024.0;

if (propFlat) {
  vec2 mark = vPropUv;
  vec2 unit = vec2(1.0);

  if (propLayer > 21.5) {
    mark = townRegion(vPropUv, vLook.w);
    unit = vec2(510.0, 200.0) / 2048.0;
  } else if (propLayer > 20.5) {
    mark = digitRegion(vPropUv, vLook.w);
    unit = vec2(72.0, 152.0) / 2048.0;
  }

  vec2 dx = propDx * unit;
  vec2 dy = propDy * unit;
  float spread = sqrt(max(dot(dx, dx), dot(dy, dy))) * 2048.0;
  float held = min(1.0, 20.0 / max(spread, 1e-3));
  propColor = textureGrad(uPropAtlas, mark, dx * held, dy * held);
  propDetail.z = textureGrad(uPropGloss, mark, dx * held, dy * held).r;
} else if (propLayer > 22.5) {
  propColor = vec4(1.0);
} else if (!propPane) {
  vec3 coord = vec3(vPropUv, propLayer - 1.0);
  propColor = textureGrad(uPropColor, coord, propDx, propDy);
  propDetail = textureGrad(uPropDetail, coord, propDx, propDy).xyz;
} else {
  propColor = vec4(0.0);
}

float propVertical = 1.0 - smoothstep(0.35, 0.8, abs(propUp.y));
float propStain = texture(uNoise, propPosition.xz * 48.0 * FINE + propPosition.y * 0.061).g;
float propFace = smoothstep(-0.12, 0.12, abs(propUp.x) - abs(propUp.z));
float propRun = mix(texture(uNoise, vec2(propPosition.x * 216.0 * FINE, propPosition.y * 0.021)).b, texture(uNoise, vec2(propPosition.z * 216.0 * FINE + 0.37, propPosition.y * 0.021)).b, propFace);
float propFinger = mix(texture(uNoise, vec2(propPosition.x * 96.0 * FINE, propPosition.y * 0.05)).g, texture(uNoise, vec2(propPosition.z * 96.0 * FINE, propPosition.y * 0.05)).g, propFace);
float propOpen = smoothstep(0.12, 0.6, vPlace.y);
float propGround = vPlace.x;

diffuseColor.rgb = propColor.rgb * vTint.rgb;
diffuseColor.rgb *= mix(1.0, mix(0.8, 1.15, propStain) * mix(1.0, mix(1.04, 0.8, smoothstep(0.45, 0.75, propRun)), propVertical), propPlain);

float propSplash = (1.0 - smoothstep(0.06, 0.62 + (propFinger - 0.5) * 0.7, propGround)) * propVertical * step(-0.6, propGround);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.42) + vec3(0.008, 0.0065, 0.0045), propSplash * mix(0.42, 0.8, propPlain));

if (propLayer > 22.5) {
  vec2 panel = vec2(mix(propPosition.x, propPosition.z, step(0.5, propFace)), propPosition.y);
  vec4 broad = texture(uNoise, vec2(panel.x * 420.0 * FINE, panel.y * 0.47));
  vec4 fine = texture(uNoise, vec2(panel.x * 2900.0 * FINE, panel.y * 3.1));
  float low = 1.0 - smoothstep(0.42, 1.05 + 0.5 * (broad.b - 0.5), propGround);
  float speckle = smoothstep(0.52, 0.82, fine.b * 0.5 + broad.g * 0.3 + low * 0.24);
  propSoil = clamp(low * low * 0.62 + speckle * low * 0.3 + smoothstep(0.55, 0.85, propUp.y) * 0.1 + smoothstep(0.5, 0.8, propRun) * propVertical * 0.1, 0.0, 0.9);

  if (propCoat) {
    float chalk = mix(0.88, 1.1, broad.r) * mix(0.97, 1.03, fine.g);
    float blister = fine.b * 0.36 + broad.g * 0.4 + broad.b * 0.24 + low * 0.15 + (1.0 - vPlace.y) * 0.1;
    propRust = smoothstep(0.835, 0.865, blister);
    float halo = smoothstep(0.76, 0.87, blister) * propVertical;
    diffuseColor.rgb *= chalk;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.52, 0.36), halo * 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.075, 0.03, 0.014), vec3(0.14, 0.062, 0.026), fine.r), propRust);
  } else {
    diffuseColor.rgb = vec3(0.004);
    propSoil *= 0.5;
  }

  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.092, 0.077, 0.055) * mix(0.7, 1.2, fine.r), propSoil * (propCoat ? 0.86 : 0.3));
}

float propMossNoise = texture(uNoise, propPosition.xz * 368.0 * FINE + propPosition.y * 0.19).g * 0.55 + texture(uNoise, propPosition.xz * 1740.0 * FINE + propPosition.y).b * 0.45;
float propMoss = vTint.a * smoothstep(0.42, 0.68, propMossNoise + 0.16 * propUp.y + 0.12 * propSplash);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.06, 0.022) * (0.55 + dot(vTint.rgb, vec3(0.45))), propMoss * 0.8);

float propExposed = clamp(propUp.y * 0.75 + 0.42, 0.0, 1.0);
float propWet = clamp(uFilm * 1.15, 0.0, 1.0) * mix(propExposed, 1.0, propVertical * smoothstep(0.35, 0.75, propRun) * 0.6);
propWet = max(propWet, propSplash * 0.85 * clamp(uFilm * 1.5, 0.0, 1.0));
propWet *= mix(0.3, 1.0, propOpen) * (1.0 - clamp(vSurface.w * 1.2, 0.0, 0.85));
diffuseColor.rgb *= mix(1.0, 0.66, propWet * (1.0 - vSurface.y) * propPlain);
vec3 propRoom = vec3(0.0);

if (propPane) {
  vec2 size = vTint.rg * 2.0;
  float seed = vTint.b * 10.0 + vLook.w;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), propUp) + vec3(1e-5, 0.0, 0.0));
  vec3 local = vec3(dot(propRay, right), propRay.y, -dot(propRay, propUp));
  float lit = vSurface.z > 0.95 ? 1.0 : smoothstep(0.0, 0.12, vSurface.z * mix(0.4, 1.75, uStorm) - propHash(seed + 3.1));
  if (vSurface.z < 0.95) lit *= 1.0 - uGloom * mix(0.45, 1.0, step(0.5, propHash(seed + 21.0)));
  float glow;
  propRoom = roomColor(vPropUv, size, seed, local, lit, glow);
  float hang = 0.17 + 0.13 * propHash(seed + 5.0);
  float bare = vTint.a / 1.6;
  hang *= 1.0 - bare * 0.75;
  float drawn = step(0.78, propHash(seed + 9.0)) * 0.2 * (1.0 - bare);
  float edge = min(vPropUv.x, 1.0 - vPropUv.x);
  float fold = 0.5 + 0.5 * sin(edge * size.x * 78.0 + sin(vPropUv.y * 5.0) * 0.8);
  float foldFade = clamp(1.0 - fwidth(edge * size.x * 78.0) * 0.4, 0.0, 1.0);
  fold = mix(0.5, fold, foldFade);
  float curtain = 1.0 - smoothstep(hang + drawn, hang + drawn + max(0.012, fwidth(edge)), edge);
  curtain = max(curtain, smoothstep(0.86, 0.88, vPropUv.y));
  vec3 cloth = mix(vec3(0.5, 0.49, 0.44), vec3(0.46, 0.41, 0.32), step(0.6, propHash(seed + 11.0))) * (0.6 + 0.4 * fold);
  propRoom = mix(propRoom, cloth * (uAmbientSky * 0.2 + vec3(1.0, 0.55, 0.22) * 0.62 * lit), curtain * 0.9);
  diffuseColor.rgb = vec3(0.004);
  propDetail.z = 0.07;
}
`;

const ROUGHNESS = /* glsl */ `
float roughnessFactor = mix(clamp(propDetail.z * vSurface.x, 0.05, 1.0), 0.95, propMoss * 0.7);
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.32), propWet * 0.75);
roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.5), smoothstep(1.5, 9.0, propGrain) * propPlain);
if (propPane) roughnessFactor = 0.08 + 0.1 * uFilm * propStain;
if (propCoat) roughnessFactor = mix(mix(clamp(0.5 * vSurface.x, 0.16, 0.5), 0.12, propWet * 0.7), 0.88, max(propRust, propSoil * (1.0 - 0.4 * propWet)));
if (propShield) roughnessFactor = 0.06 + 0.4 * propSoil;
`;

const NORMAL = /* glsl */ `
vec3 propEdge0 = dFdx(-vViewPosition);
vec3 propEdge1 = dFdy(-vViewPosition);
vec3 propPerp1 = cross(propEdge1, normal);
vec3 propPerp0 = cross(normal, propEdge0);
vec3 propTangent = propPerp1 * propDx.x + propPerp0 * propDy.x;
vec3 propBitangent = propPerp1 * propDx.y + propPerp0 * propDy.y;
float propLength = max(dot(propTangent, propTangent), dot(propBitangent, propBitangent));
propLength = propLength == 0.0 ? 0.0 : inversesqrt(propLength);
vec2 propSlope = (propDetail.xy * 2.0 - 1.0) * propPlain * mix(1.2, 0.6, propMoss) * (1.0 - 0.7 * smoothstep(2.0, 10.0, propGrain));
normal = normalize(propTangent * propLength * propSlope.x + propBitangent * propLength * propSlope.y + normal * sqrt(max(0.05, 1.0 - dot(propSlope, propSlope))));
`;

const EMISSIVE = /* glsl */ `
if (propPane) {
  float facing = clamp(-dot(propRay, propUp), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
  vec3 mirrored = stormHaze(normalize(reflect(propRay, normalize(propUp + vec3(0.0, 0.012 * propStain, 0.0))) + vec3(0.0, 0.12, 0.0)));
  totalEmissiveRadiance += propRoom * (1.0 - fresnel) * 0.92 + mirrored * (0.035 + fresnel * 0.25) * mix(0.35, 1.0, propOpen);
} else if (propLayer > 22.5) {
  float facing = clamp(-dot(propRay, propUp), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
  vec3 bounce = reflect(propRay, propUp);
  float skyline = texture(uNoise, vec2(atan(bounce.x, bounce.z) * 0.32, 0.31)).r * 0.24 - 0.05;
  propSky = mix(0.22, 1.0, smoothstep(skyline - 0.03, skyline + 0.05, bounce.y));
  vec3 mirrored = stormHaze(normalize(bounce + vec3(0.0, 0.1, 0.0))) * propSky;
  float shine = propCoat ? (0.012 + fresnel * 0.34) * (1.0 - propRust) : 0.03 + fresnel * 0.5;
  totalEmissiveRadiance += mirrored * shine * (1.0 - propSoil) * mix(0.25, 1.0, propOpen);
  if (propShield) totalEmissiveRadiance += uAmbientSky * (0.006 + 0.02 * smoothstep(0.35, 0.7, propStain) * (1.0 - facing * 0.5));
} else if (propLayer < 0.5 && vSurface.z > 0.88) {
  totalEmissiveRadiance += propColor.rgb * vTint.rgb * 2.4 * mix(0.35, 1.0, smoothstep(0.1, 0.6, uStorm));
} else if (propFlat && vSurface.z > 0.03) {
  float back = clamp(-dot(propRay, propUp), 0.0, 1.0);
  float cone = smoothstep(0.8, 0.985, dot(propRay, uBeam.xyz)) * uBeam.w;
  float carry = mix(0.75, 2.6, smoothstep(12.0, 50.0, propRange)) * smoothstep(420.0, 160.0, propRange);
#ifdef CHASE
  float homeward = headSpread(propPosition) * mix(0.35, 1.5, smoothstep(6.0, 42.0, propRange)) * smoothstep(300.0, 130.0, propRange);
  vec3 behind = propPosition - uTail.xyz;
  float trailing = step(0.0, dot(behind, uTailAim));
  vec3 returned = HEAD_TINT * homeward + TAIL_TINT * (uTail.w * trailing * 1.6 / (1.0 + dot(behind, behind) * 0.012));
  returned += uAmbientSky * 2.4 * trailing * smoothstep(16.0, 42.0, propRange);
  totalEmissiveRadiance += propColor.rgb * propColor.rgb * vTint.rgb * vSurface.z * smoothstep(0.25, 0.8, back) * (uAmbientSky * 0.12 + returned);
#else
  totalEmissiveRadiance += propColor.rgb * propColor.rgb * vTint.rgb * vSurface.z * smoothstep(0.25, 0.8, back) * (0.16 + cone * carry);
#endif
}

totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.56, 0.25) * vSurface.w * uPropWarm;
`;

const OCCLUSION = /* glsl */ `
#include <lights_fragment_end>
float propShelter = mix(0.22, 1.0, propOpen) * (propShield ? propSky : 1.0);
reflectedLight.indirectSpecular *= propShelter;
reflectedLight.directSpecular *= propShelter;
`;

export interface PropMaterial {
  material: MeshStandardMaterial;
  beam: Vector4;
}

export const CUT_HEIGHT = 0.16;

export const createPropMaterial = (textures: PropTextures): PropMaterial => {
  const beam = new Vector4(0, 0, -1, 1);
  const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });

  useAtmosphere(
    material,
    (shader) => {
      shader.uniforms.uPropColor = { value: textures.color };
      shader.uniforms.uPropDetail = { value: textures.detail };
      shader.uniforms.uPropAtlas = { value: textures.atlas };
      shader.uniforms.uPropGloss = { value: textures.gloss };
      shader.uniforms.uPropWarm = { value: 1.5 };
      shader.uniforms.uCutHeight = { value: CUT_HEIGHT };
      shader.uniforms.uBeam = { value: beam };
      shader.uniforms.uFrame = frameIndex;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERTEX_PARS)
        .replace('#include <color_vertex>', VERTEX_LOOK)
        .replace('#include <begin_vertex>', VERTEX_MAIN);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\n' + FRAGMENT_PARS)
        .replace('#include <map_fragment>', MAP)
        .replace('#include <color_fragment>', '')
        .replace('#include <roughnessmap_fragment>', ROUGHNESS)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.y;')
        .replace('#include <normal_fragment_maps>', NORMAL)
        .replace('#include <emissivemap_fragment>', EMISSIVE)
        .replace('#include <lights_fragment_end>', OCCLUSION);
    },
    'props4',
  );

  return { material, beam };
};
