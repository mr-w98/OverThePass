import { AdditiveBlending, type DataTexture, type IUniform, Matrix4, MeshDepthMaterial, MeshPhysicalMaterial, MeshStandardMaterial, type Texture, Vector2, Vector3, Vector4 } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';
import { Quality } from '../core/types';
import { atmosphere, underChase } from '../render/atmosphere';
import { SPACE } from './bikeAsset';
import { createPalette, Glow } from './bikePalette';
import { BIKE_ZONES } from './bikeZones';
import { BIKE, LEVER } from './dimensions';

export const PART_COUNT = 16;
export const CABLE_COUNT = 4;

export interface BikeUniforms {
  uBikeWet: IUniform<number>;
  uBikeRain: IUniform<number>;
  uBikeTime: IUniform<number>;
  uBikeFlow: IUniform<number>;
  uBikeDirt: IUniform<number>;
  uBikeDust: IUniform<number>;
  uBikeScrape: IUniform<Vector2>;
  uBikeParts: IUniform<number[]>;
  uBikeTail: IUniform<number>;
  uBikeStop: IUniform<number>;
  uBikeRing: IUniform<number>;
  uBikeLamp: IUniform<number>;
  uBikeCrack: IUniform<Vector2>;
  uBikeDetail: IUniform<Texture>;
  uBikeDrops: IUniform<Texture>;
  uBikePalette: IUniform<DataTexture>;
  uBikeSteer: IUniform<Matrix4>;
  uBikeBars: IUniform<Matrix4>;
  uBikeScene: IUniform<Texture | null>;
  uBikeSceneReady: IUniform<number>;
  uBikeMirror: IUniform<Texture | null>;
  uBikeMirrorMatrix: IUniform<Matrix4>;
  uBikeMirrorReady: IUniform<number>;
  uBikeDent: IUniform<Vector2>;
  uBikeBend: IUniform<Vector2>;
  uBikeHeld: IUniform<Vector3>;
  uBikeBow: IUniform<Vector3[]>;
  uBikeGlare: IUniform<Vector3>;
  uBikeShard: IUniform<Vector2>;
  uBikeShiver: IUniform<Vector2>;
  uBikeBreath: IUniform<Vector2>;
}

export interface StatusUniforms {
  uBikeZoneTint: IUniform<Vector4[]>;
  uBikeZoneShade: IUniform<number[]>;
  uBikeSky: IUniform<Vector3>;
  uBikeSun: IUniform<Vector3>;
}

export const createStatusUniforms = (): StatusUniforms => ({
  uBikeZoneTint: { value: Array.from({ length: BIKE_ZONES }, () => new Vector4(1, 1, 1, 0)) },
  uBikeZoneShade: { value: new Array<number>(BIKE_ZONES).fill(1) },
  uBikeSky: { value: new Vector3(0.5, 0.54, 0.56) },
  uBikeSun: { value: new Vector3(1, 0.98, 0.94) },
});

export const createBikeUniforms = (detail: Texture, drops: Texture): BikeUniforms => ({
  uBikeWet: { value: 0.6 },
  uBikeRain: { value: 0.5 },
  uBikeTime: { value: 0 },
  uBikeFlow: { value: 0 },
  uBikeDirt: { value: 0.35 },
  uBikeDust: { value: 0 },
  uBikeScrape: { value: new Vector2() },
  uBikeParts: { value: new Array<number>(PART_COUNT).fill(1) },
  uBikeTail: { value: 0.35 },
  uBikeStop: { value: 0 },
  uBikeRing: { value: 1 },
  uBikeLamp: { value: 1 },
  uBikeCrack: { value: new Vector2() },
  uBikeDetail: { value: detail },
  uBikeDrops: { value: drops },
  uBikePalette: { value: createPalette() },
  uBikeSteer: { value: new Matrix4() },
  uBikeBars: { value: new Matrix4() },
  uBikeScene: { value: null },
  uBikeSceneReady: { value: 0 },
  uBikeMirror: { value: null },
  uBikeMirrorMatrix: { value: new Matrix4() },
  uBikeMirrorReady: { value: 0 },
  uBikeDent: { value: new Vector2() },
  uBikeBend: { value: new Vector2() },
  uBikeHeld: { value: new Vector3() },
  uBikeBow: { value: Array.from({ length: CABLE_COUNT }, () => new Vector3()) },
  uBikeGlare: { value: new Vector3() },
  uBikeShard: { value: new Vector2() },
  uBikeShiver: { value: new Vector2() },
  uBikeBreath: { value: new Vector2() },
});

const glsl = (value: number): string => value.toFixed(5);

const point = (v: Vector3): string => `vec3(${glsl(v.x)}, ${glsl(v.y)}, ${glsl(v.z)})`;

const ZONES: [number, number, number, number][] = [
  [0.455, 1.09, -0.28, 0.055],
  [0.44, 1.235, -0.35, 0.075],
  [0.44, 1.08, -0.4, 0.07],
  [0.165, 0.855, -0.47, 0.045],
  [0.162, 0.872, -0.1, 0.11],
  [0.152, 0.43, -0.03, 0.115],
  [0.285, 0.41, 0.215, 0.07],
  [0.152, 0.77, 0.18, 0.07],
  [0.24, 0.45, 0.62, 0.17],
  [0.14, 0.32, 0.735, 0.06],
  [0.14, 0.33, -0.73, 0.06],
  [0.168, 0.6, -0.3, 0.07],
  [0.13, 0.5, -0.66, 0.075],
  [0.145, 0.83, 0.46, 0.09],
];

const DENTS: [number, number, number, number, number][] = [
  [0.156, 0.9, -0.175, 0.115, 1],
  [0.15, 0.872, -0.055, 0.092, 0.62],
  [0.112, 0.952, -0.098, 0.074, 0.5],
  [0.134, 0.885, -0.268, 0.068, 0.42],
];

const TOUCHED: [Vector3, number][] = [
  [new Vector3(0, 1.012, -0.383), 0.03],
  [new Vector3(-0.03, 1.046, -0.43), 0.036],
  [BIKE.fuelCapCenter, 0.05],
  [new Vector3(0.278, 1.1, -0.298), 0.024],
  [new Vector3(-0.276, 1.1, -0.294), 0.026],
  [new Vector3(0.36, 1.09, -0.368), 0.034],
  [new Vector3(-0.36, 1.09, -0.368), 0.034],
];
const MIRROR_NECK = new Vector3(0.352, 1.236, -0.35);

export const onMirrorHead = (x: number, y: number): boolean => {
  return Math.abs(x) > MIRROR_NECK.x && y > 1.15;
};

const PLAIN_CURVE = 2.7;
export const CHASE_CURVE = 1.45;
const PALM = [0.294, 0.32, 0.412, 0.438];
const PADS = [0.3467, 0.3724];

const VERTEX_HEAD = `
#define BIKE_SPAN ${glsl(SPACE.span)}
#define BIKE_LOW ${point(SPACE.low)}
attribute vec4 aTag;
uniform float uBikeParts[${PART_COUNT}];
uniform vec2 uBikeScrape;
uniform vec2 uBikeDent;
uniform vec2 uBikeBend;
varying vec2 vBikeUv;
varying vec3 vBikeNormal;
varying vec3 vBikePoint;
#ifdef BIKE_STATUS
attribute float aZone;
uniform vec4 uBikeZoneTint[${BIKE_ZONES}];
uniform float uBikeZoneShade[${BIKE_ZONES}];
varying vec4 vBikeZone;
varying float vBikeShade;
#endif
#ifdef BIKE_PALETTE
uniform highp sampler2D uBikePalette;
flat varying vec4 vBikeTint;
flat varying vec4 vBikeSurface;
flat varying vec4 vBikeExtra;
varying float vBikeWear;
#endif
#ifdef BIKE_CABLE
uniform mat4 uBikeSteer;
uniform mat4 uBikeBars;
uniform vec3 uBikeBow[${CABLE_COUNT}];

mat4 bikeCableTurn(float reach) {
  float bars = smoothstep(0.05, 0.2, reach);

  return uBikeSteer * (mat4(1.0) * (1.0 - bars) + uBikeBars * bars);
}
#endif
#include <common>
#ifdef HAUNTED
uniform vec2 uBikeShiver;

float bikeShiver(vec3 p) {
  float swing = p.x < 0.0 ? uBikeShiver.x : uBikeShiver.y;
  float height = clamp((p.y - 1.1) * 7.0, 0.0, 1.0);

  return swing * height * height;
}
#endif

void bikeDent(inout vec3 p, inout vec3 bent, vec3 n, vec3 center, float radius, float depth) {
  vec3 away = (p - center) * vec3(1.0, 1.35, 0.78);
  float k = 1.0 - dot(away, away) / (radius * radius);

  if (k <= 0.0) return;

  vec3 slope = away * (-4.0 * k * depth / (radius * radius));
  bent += slope - n * dot(slope, n);
  p -= n * (depth * k * k);
}`;

const VERTEX_NORMAL = `
#include <beginnormal_vertex>
vec3 bikePoint = position * BIKE_SPAN + BIKE_LOW;
#ifdef BIKE_CABLE
float bikeHold = aTag.z / 255.0;
mat4 bikeTurn = bikeCableTurn(abs(bikePoint.x));
objectNormal = normalize(mix(objectNormal, mat3(bikeTurn) * objectNormal, bikeHold));
#else
vec2 bikeHurt = bikePoint.x < 0.0 ? vec2(uBikeDent.x, uBikeBend.x) : vec2(uBikeDent.y, uBikeBend.y);

if (aTag.z > 0.5) {
  float bikeReach = aTag.z / 255.0;
  bikePoint += ${point(LEVER.bend)} * (bikeHurt.y * bikeReach * bikeReach);
}

if (aTag.x < 0.5 && bikeHurt.x > 0.0005) {
  vec3 bikeFlat = objectNormal;
${DENTS.map(([x, y, z, r, k]) => `  bikeDent(bikePoint, objectNormal, bikeFlat, vec3(${glsl(x)} * sign(bikePoint.x), ${glsl(y)}, ${glsl(z)}), ${glsl(r)}, bikeHurt.x * ${glsl(k * 0.026)});`).join('\n')}
  objectNormal = normalize(objectNormal);
}
#endif
vBikeUv = uv * 2.0;
vBikePoint = bikePoint;
#ifdef BIKE_GLASS
if (bikePoint.z > -0.6) objectNormal = normalize(${point(BIKE.gaugeNormal)} + (bikePoint - ${point(BIKE.gaugeCenter)}) * vec3(2.2, 1.6, 1.6));
#endif
#ifdef BIKE_STATUS
int bikeZone = int(aZone + 0.5);
vBikeZone = uBikeZoneTint[bikeZone];
vBikeShade = uBikeZoneShade[bikeZone];
#endif
#ifdef BIKE_PALETTE
int bikeSlot = int(aTag.x + 0.5);
vBikeTint = texelFetch(uBikePalette, ivec2(bikeSlot, 0), 0);
vBikeSurface = texelFetch(uBikePalette, ivec2(bikeSlot, 1), 0);
vBikeExtra = texelFetch(uBikePalette, ivec2(bikeSlot, 2), 0);

if (int(vBikeExtra.w + 0.5) == ${Glow.Mirror}) {
#ifdef HAUNTED
  objectNormal = normalize(objectNormal + (bikePoint - ${point(BIKE.mirrorCenter)} * vec3(sign(bikePoint.x), 1.0, 1.0)) * ${CHASE_CURVE});
  objectNormal = normalize(objectNormal + vec3(0.35, 1.0, 0.0) * bikeShiver(bikePoint) * 5.0);
#else
  objectNormal = normalize(objectNormal + (bikePoint - ${point(BIKE.mirrorCenter)} * vec3(sign(bikePoint.x), 1.0, 1.0)) * ${PLAIN_CURVE});
#endif
}

vBikeWear = 0.0;
float bikeScraped = bikePoint.x < 0.0 ? uBikeScrape.x : uBikeScrape.y;

if (bikeScraped > 0.001) {
  vec3 bikeSide = vec3(abs(bikePoint.x), bikePoint.yz);
  float bikeOut = smoothstep(-0.15, 0.6, normal.x * sign(bikePoint.x));
${ZONES.map(([x, y, z, r]) => `  vBikeWear = max(vBikeWear, 1.0 - length((bikeSide - vec3(${glsl(x)}, ${glsl(y)}, ${glsl(z)})) * vec3(1.0, 1.1, 0.5)) / ${glsl(r)});`).join('\n')}
  vBikeWear *= bikeScraped * bikeOut;
}
#endif
vBikeNormal = objectNormal;`;

const VERTEX_POSITION = `
#include <begin_vertex>
#ifdef BIKE_CABLE
transformed = mix(bikePoint, (bikeTurn * vec4(bikePoint, 1.0)).xyz, bikeHold) + uBikeBow[int(aTag.w + 0.5)] * (4.0 * bikeHold * (1.0 - bikeHold));
transformed = (transformed - BIKE_LOW) / BIKE_SPAN;
#else
transformed = (bikePoint - BIKE_LOW) / BIKE_SPAN;
#endif
#ifdef HAUNTED
int bikePiece = int(aTag.y + 0.5);

if (bikePiece == 1 || bikePiece == 2) {
  vec3 bikeHere = (transformed * BIKE_SPAN) + BIKE_LOW;
  if (uBikeParts[bikePiece] < 0.5 && abs(bikeHere.x) > ${glsl(MIRROR_NECK.x)} && bikeHere.y > 1.15) bikeHere = ${point(MIRROR_NECK)} * vec3(sign(bikeHere.x), 1.0, 1.0);
  bikeHere += vec3(0.35, 0.25, 1.0) * bikeShiver(bikeHere);
  transformed = (bikeHere - BIKE_LOW) / BIKE_SPAN;
} else {
  transformed *= uBikeParts[bikePiece];
}
#else
transformed *= uBikeParts[int(aTag.y + 0.5)];
#endif`;

const FRAGMENT_HEAD = `
#include <common>
varying vec2 vBikeUv;
varying vec3 vBikeNormal;
varying vec3 vBikePoint;
#ifdef BIKE_STATUS
varying vec4 vBikeZone;
varying float vBikeShade;
#endif
uniform sampler2D uBikeDetail;
uniform sampler2D uBikeDrops;
uniform float uBikeWet;
uniform float uBikeRain;
uniform float uBikeTime;
uniform float uBikeFlow;
uniform float uBikeDirt;
uniform float uBikeDust;
uniform vec3 uBikeHeld;
uniform vec3 uBikeGlare;
uniform vec3 uBikeSun;
uniform vec3 uBikeSky;
#ifdef BIKE_PALETTE
flat varying vec4 vBikeTint;
flat varying vec4 vBikeSurface;
flat varying vec4 vBikeExtra;
varying float vBikeWear;
uniform float uBikeTail;
uniform float uBikeRing;
uniform float uBikeLamp;
uniform sampler2D uBikeScene;
uniform float uBikeSceneReady;
uniform sampler2D uBikeMirror;
uniform mat4 uBikeMirrorMatrix;
uniform float uBikeMirrorReady;
uniform vec4 uRear;
#ifdef HAUNTED
uniform vec2 uBikeShard;
uniform vec2 uBikeBreath;
uniform float uBikeStop;

float mirrorCracks(vec2 p, float amount, float size, float foot) {
  float reach = size * (0.35 + amount * 1.5);
  float width = foot * 0.75 + 0.00008;
  float lines = 0.0;

  for (int i = 0; i < 9; i++) {
    float turn = float(i) * 0.698 + fract(float(i) * 0.618) * 0.5;
    float most = reach * (0.45 + 0.55 * fract(float(i) * 0.371 + 0.2));
    vec2 along = vec2(cos(turn), sin(turn));
    float ahead = dot(p, along);
    float wander = (textureLod(uBikeDetail, vec2(ahead * 9.0, turn), 2.0).b - 0.5) * 0.0026;
    float line = 1.0 - smoothstep(width * 0.35, width, abs(dot(p, vec2(-along.y, along.x)) + wander));
    lines = max(lines, line * min(1.0, 0.00034 / width) * step(0.0, ahead) * (1.0 - smoothstep(most * 0.75, most, ahead)));
  }

  float turn = atan(p.y, p.x);
  float facet = length(p) * cos(mod(turn + 0.2, 0.698) - 0.349);
  float web = size * 0.17;
  float near = abs(facet - web * (1.0 + step(web * 1.6, facet) * 1.3));
  float ring = (1.0 - smoothstep(width * 0.3, width, near)) * min(1.0, 0.0003 / width);

  return max(lines, ring * 0.7 * step(facet, reach * 0.6));
}
#endif
uniform mat4 projectionMatrix;
#else
uniform vec2 uBikeCrack;
#endif

vec3 bikeBeads(vec2 uv, float amount, float salt, float pace) {
  vec4 drop = texture2D(uBikeDrops, uv);
  float id = drop.a;
  float alive = step(fract(id * 7.31 + salt), amount) * step(0.03, id);
  float phase = fract(id * 13.7 + salt + uBikeTime * pace * (0.35 + id));
  float grow = smoothstep(0.0, 0.42, phase) * (1.0 - smoothstep(0.93, 1.0, phase));
  vec2 texel = fwidth(uv) * 1024.0;
  float blur = log2(max(max(texel.x, texel.y), 1.0));
  float cut = 1.0 - grow;
  float mask = alive * smoothstep(cut, cut + 0.3, drop.b);

  return vec3(drop.rg * 2.0 - 1.0, mask * (1.0 - smoothstep(2.1, 3.9, blur)));
}

vec3 bikePerturb(vec3 eye, vec3 surface, vec2 uv, vec2 slope, float facing) {
  vec3 q0 = dFdx(eye);
  vec3 q1 = dFdy(eye);
  vec2 st0 = dFdx(uv);
  vec2 st1 = dFdy(uv);
  vec3 q1perp = cross(q1, surface);
  vec3 q0perp = cross(surface, q0);
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float scale = det == 0.0 ? 0.0 : inversesqrt(det);

  return normalize(surface + (T * slope.x + B * slope.y) * scale * facing);
}

vec3 bikeFacing(vec3 bent, vec3 toEye) {
  return normalize(bent + toEye * max(0.34 - dot(bent, toEye), 0.0));
}

vec4 bikeWater(vec3 up, float amount) {
  if (uBikeWet + uBikeRain < 0.002) return vec4(0.0);

  vec3 still = bikeBeads(vBikeUv * 5.3, amount * 0.95, 0.0, 0.03 + 0.13 * uBikeRain);
  vec3 fine = bikeBeads(vBikeUv.yx * 11.9 + 0.37, amount * 0.5, 0.43, 0.05 + 0.2 * uBikeRain);
  float level = smoothstep(0.6, 0.9, up.y);
  vec2 run = vBikeUv * vec2(4.9, mix(2.6, 4.9, level)) + vec2(0.31, mix(uBikeTime * 0.085, -uBikeFlow, level));
  vec3 moving = bikeBeads(run, amount * 0.34, 0.77, 0.02);
  float mask = max(still.z, max(fine.z, moving.z));
  vec2 bend = still.z >= mask ? still.xy : (moving.z >= mask ? moving.xy : fine.yx);
#ifdef BIKE_ULTRA
  vec3 mist = bikeBeads(vBikeUv * 27.0 + 0.61, amount * 0.5, 0.19, 0.04 + 0.12 * uBikeRain);
  bend = mist.z > mask ? mist.xy : bend;
  mask = max(mask, mist.z * 0.85);
#endif

  return vec4(bend, mask, moving.z);
}

float bikeHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);

  return fract((q.x + q.y) * q.z);
}

float bikeNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  return mix(mix(bikeHash(cell), bikeHash(cell + vec2(1.0, 0.0)), f.x), mix(bikeHash(cell + vec2(0.0, 1.0)), bikeHash(cell + 1.0), f.x), f.y);
}

float bikeTouch(vec3 p) {
  float nearest = 0.0;
${TOUCHED.map(([at, r]) => `  nearest = max(nearest, 1.0 - length(p - ${point(at)}) / ${glsl(r)});`).join('\n')}
  return smoothstep(0.0, 0.55, nearest);
}

float bikeContact(vec3 p) {
  float across = abs(p.x);

  if (across < 0.29 || p.y < 1.04) return 1.0;

  if (p.z > -0.343) {
    float palm = smoothstep(${glsl(PALM[0])}, ${glsl(PALM[1])}, across) * (1.0 - smoothstep(${glsl(PALM[2])}, ${glsl(PALM[3])}, across));

    return 1.0 - 0.74 * palm * uBikeHeld.z;
  }

  vec2 gap = (vec2(across) - vec2(${PADS.map(glsl).join(', ')})) / 0.0105;
  vec2 pads = exp(-gap * gap);

  return 1.0 - 0.7 * max(pads.x, pads.y) * (p.x < 0.0 ? uBikeHeld.x : uBikeHeld.y);
}

float bikeRay(vec2 p, float turn, float reach) {
  vec2 along = vec2(cos(turn), sin(turn));
  float ahead = dot(p, along);
  float wander = (texture2D(uBikeDetail, vec2(ahead * 9.0, turn)).b - 0.5) * 0.0026;
  float width = fwidth(ahead) * 0.75 + 0.00008;

  float line = 1.0 - smoothstep(width * 0.35, width, abs(dot(p, vec2(-along.y, along.x)) + wander));

  return line * min(1.0, 0.00024 / width) * step(0.0, ahead) * (1.0 - smoothstep(reach * 0.75, reach, ahead));
}

float bikeCracks(vec2 p, float amount, float size) {
  if (amount < 0.02) return 0.0;

  float reach = size * (0.35 + amount * 1.5);
  float lines = 0.0;

  for (int i = 0; i < 9; i++) {
    float spin = float(i) * 0.698 + fract(float(i) * 0.618) * 0.5;
    lines = max(lines, bikeRay(p, spin, reach * (0.45 + 0.55 * fract(float(i) * 0.371 + 0.2))));
  }

  float turn = atan(p.y, p.x);
  float facet = length(p) * cos(mod(turn + 0.2, 0.698) - 0.349);
  float web = size * 0.17;
  float near = abs(facet - web * (1.0 + step(web * 1.6, facet) * 1.3));
  float edge = min(fwidth(facet), 0.004) * 0.75 + 0.00006;
  float ring = (1.0 - smoothstep(edge * 0.3, edge, near)) * min(1.0, 0.0002 / edge);

  return max(lines, ring * 0.7 * step(facet, reach * 0.6) * step(0.35, fract(sin(floor((turn + 0.2) / 0.698) * 12.9) * 43.7)));
}`;

const FRAGMENT_COLOR = `
#include <color_fragment>
#ifdef BIKE_PALETTE
diffuseColor.rgb = vBikeTint.rgb;
#endif`;

const FRAGMENT_NORMAL = `
#include <normal_fragment_maps>
vec3 bikeCoatNormal = normal;
vec3 bikeGlow = vec3(0.0);
float bikeCoat = 0.0;
float bikeBead = 0.0;
float bikeCoatRoughness = 0.1;
{
  vec3 up = normalize(vBikeNormal);
  float exposure = smoothstep(-0.35, 0.55, up.y + 0.22 * up.z);
  float wet = uBikeWet * mix(0.35, 1.0, exposure);
#ifdef BIKE_PALETTE
  vec3 bake = texture2D(aoMap, vAoMapUv).rgb;
  int glow = int(vBikeExtra.w + 0.5);
  float metal = vBikeSurface.x;
  float rough = vBikeTint.a;
  vec4 detail = texture2D(uBikeDetail, vBikeUv * vBikeSurface.z);
  vec4 broad = texture2D(uBikeDetail, vBikeUv * 3.1);
  broad.b = broad.b * 0.5 + texture2D(uBikeDetail, vBikeUv.yx * 10.7 + 0.31).b * 0.5;
  vec4 fleck = texture2D(uBikeDetail, vBikeUv * vec2(1.7, 23.0) + 0.17);
  vec3 tint = diffuseColor.rgb;
  float coat = vBikeExtra.x;

  if (glow == ${Glow.Tank}) {
    float across = abs(vBikePoint.x);
    float soft = fwidth(vBikePoint.x) + 0.00008;
    float broadLine = 1.0 - smoothstep(0.0011, 0.0011 + soft, abs(across - 0.0500));
    float fineLine = 1.0 - smoothstep(0.0004, 0.0004 + soft, abs(across - 0.0548));
    float flank = 1.0 - smoothstep(0.0, fwidth(vBikePoint.y) + 0.0001, vBikePoint.y - 0.8225);
    float upper = step(0.86, vBikePoint.y) * smoothstep(-0.204, -0.198, vBikePoint.z);
    float cream = max(max(broadLine, fineLine * 0.8) * upper, flank);
    tint = mix(tint, vec3(0.5, 0.42, 0.29), cream);
    metal *= 1.0 - cream;
  } else if (glow == ${Glow.Rotor}) {
    vec2 hub = vBikePoint.z < 0.0 ? vec2(${glsl(BIKE.frontAxle.y)}, ${glsl(BIKE.frontAxle.z)}) : vec2(${glsl(BIKE.rearAxle.y)}, ${glsl(BIKE.rearAxle.z)});
    float turned = texture2D(uBikeDetail, vec2(0.31, length(vBikePoint.yz - hub) * 5.0)).a;
    rough += (turned - 0.5) * 0.4;
    tint *= 0.86 + turned * 0.28;
  } else if (glow == ${Glow.Pipe}) {
    float heat = smoothstep(0.3, 0.66, vBikePoint.y) + (broad.b - 0.5) * 0.18;
    tint = mix(tint, vec3(0.44, 0.3, 0.15), smoothstep(0.08, 0.35, heat));
    tint = mix(tint, vec3(0.23, 0.14, 0.24), smoothstep(0.38, 0.62, heat));
    tint = mix(tint, vec3(0.12, 0.18, 0.3), smoothstep(0.66, 0.95, heat));
  }

  float edge = smoothstep(0.1, 0.75, (1.0 - bake.g) * 1.35 + (broad.b - 0.5) * 0.35) * vBikeExtra.y * (1.0 - vBikeExtra.z * 0.4);
  tint = mix(tint, mix(vec3(0.4, 0.41, 0.41), tint * 2.4 + 0.02, vBikeExtra.z), edge * 0.5);
  metal = mix(metal, 1.0 - vBikeExtra.z, edge * 0.5);
  rough = mix(rough, 0.36, edge * 0.4);

  float bevel = smoothstep(0.05, 0.36, (1.0 - bake.g) * 1.35) * smoothstep(0.0, 0.5, vBikeExtra.y);
  tint += (vec3(0.024) + tint * 0.5) * bevel * (1.0 - metal);
  rough = mix(rough, min(rough, 0.27), bevel * 0.75);

  float lines = (detail.a - 0.5) * metal;
  rough = clamp(rough + (broad.b - 0.5) * 0.12 + lines * 0.16, 0.05, 1.0);
  vec2 scratch = vec2(0.0);

  if (vBikePoint.y > 0.94 && vBikePoint.z < -0.2) {
    float touched = bikeTouch(vBikePoint);

    if (touched > 0.0) {
      float hairA = texture2D(uBikeDetail, vec2(dot(vBikeUv, vec2(0.83, 0.56)) * 5.0, dot(vBikeUv, vec2(-0.56, 0.83)) * 19.0)).a;
      float hairB = texture2D(uBikeDetail, vec2(dot(vBikeUv, vec2(0.42, -0.91)) * 7.0, dot(vBikeUv, vec2(0.91, 0.42)) * 23.0)).a;
      float hair = max(smoothstep(0.76, 0.92, hairA) * smoothstep(0.42, 0.62, broad.b), smoothstep(0.8, 0.94, hairB) * smoothstep(0.58, 0.4, broad.b)) * touched;
      tint = mix(tint, mix(tint * 0.62, tint * 1.7 + 0.03, vBikeExtra.z), hair * 0.5);
      tint *= mix(vec3(1.0), mix(vec3(0.9, 0.84, 0.76), vec3(1.0), broad.b), touched * 0.7);
      rough = mix(rough, rough * mix(1.35, 0.72, vBikeExtra.z), touched * 0.7) + hair * 0.16;
      coat *= 1.0 - 0.5 * hair;
      scratch.y += (hairA - 0.5) * 0.1 * hair;
    }
  }

  float low = smoothstep(0.86, 0.3, vBikePoint.y);
  float dust = clamp((1.0 - bake.b) * 0.9 + low * 0.55 + (broad.b - 0.5) * 0.9 - 0.32, 0.0, 1.0) * uBikeDirt * (1.0 - 0.7 * uBikeDust) * (0.35 + low) * (glow == ${Glow.Rotor} ? 0.3 : 1.0);
  tint = mix(tint, mix(vec3(0.062, 0.05, 0.036), vec3(0.2, 0.142, 0.088), uBikeDust), clamp(dust, 0.0, 0.85));
  rough = mix(rough, 0.86, clamp(dust, 0.0, 0.9));
  metal *= 1.0 - clamp(dust, 0.0, 0.9);
  coat *= 1.0 - clamp(dust * 1.3, 0.0, 1.0);

  if (uBikeDust > 0.0) {
    float fine = bikeNoise(vBikeUv * 900.0) * 0.6 + bikeNoise(vBikeUv * 260.0) * 0.4;
    float settle = uBikeDust * clamp((0.01 + 0.06 * smoothstep(0.3, 1.0, up.y) + 0.26 * (1.0 - bake.b) * smoothstep(-0.2, 0.6, up.y)) * (0.35 + 1.1 * fine) * (0.7 + 0.6 * broad.b), 0.0, 0.38);
    tint = mix(tint, vec3(0.34, 0.245, 0.152), settle * 0.75);
    rough = mix(rough, 0.86, settle);
    metal *= 1.0 - settle;
    coat *= 1.0 - settle * 0.7;
  }

  float worn = vBikeWear * smoothstep(0.1, 0.62, texture2D(uBikeDetail, vBikeUv * vec2(1.3, 5.9) + 0.43).b * 0.65 + broad.b * 0.35 + vBikeWear * 0.32);

  if (worn > 0.0) {
    float grit = fleck.a * 0.62 + texture2D(uBikeDetail, vBikeUv * vec2(4.1, 71.0)).a * 0.38;
    float bare = smoothstep(0.98 - worn * 1.05, 1.1 - worn * 0.95, grit * 0.85 + broad.b * 0.3);
    float smear = smoothstep(0.12, 0.7, worn) * 0.55 * broad.b;
    tint = mix(tint, vec3(0.05, 0.042, 0.032), smear);
    tint = mix(tint, mix(vec3(0.46, 0.46, 0.45), vec3(0.1, 0.1, 0.1), vBikeExtra.z), bare);
    metal = mix(metal, 1.0 - vBikeExtra.z, bare);
    rough = mix(rough, mix(0.4, 0.92, vBikeExtra.z), max(bare, smear));
    coat *= 1.0 - max(bare, smear);
    scratch = vec2(0.0, (grit - 0.5) * 1.1) * smoothstep(0.0, 0.4, worn);
  }

  vec2 slope = (detail.rg * 2.0 - 1.0) * vBikeSurface.y + scratch;
#ifdef BIKE_ULTRA
  slope += (texture2D(uBikeDetail, vBikeUv.yx * vBikeSurface.z * 3.7).gr * 2.0 - 1.0) * vBikeSurface.y * 0.4;
#endif
  float amount = vBikeSurface.w * exposure * clamp(uBikeWet * 0.55 + uBikeRain * 0.5, 0.0, 1.0);
  vec4 water = bikeWater(up, amount);
  float footprint = max(length(dFdx(vBikeUv)), length(dFdy(vBikeUv)));
  vec3 toEye = normalize(vViewPosition);
  float facing = dot(normal, toEye);
  water.xy *= smoothstep(0.02, 0.3, abs(facing)) * mix(1.0, 0.45, smoothstep(0.0004, 0.0014, footprint));
  bikeBead = water.z;
  float film = wet * smoothstep(0.3, 0.7, broad.b + 0.16 * exposure) * smoothstep(0.05, 0.45, vBikeSurface.w);
  tint *= mix(1.0, 0.66, wet * (1.0 - metal) * (1.0 - coat)) * mix(0.93, 1.07, broad.b);

#ifdef USE_CLEARCOAT
  normal = bikePerturb(-vViewPosition, normal, vBikeUv, slope, faceDirection);
  bikeCoatNormal = bikePerturb(-vViewPosition, bikeCoatNormal, vBikeUv, mix(slope * 0.3 * (1.0 - film), water.xy * 1.15, water.z), faceDirection);
  bikeCoatNormal = mix(bikeCoatNormal, bikeFacing(bikeCoatNormal, toEye), water.z * step(0.0, facing));
  vec3 bikeKey = (viewMatrix * vec4(0.0, 0.55, -0.83, 0.0)).xyz;
  float bikeLens = dot(normal - bikeCoatNormal, bikeKey) * water.z;
  tint = tint * clamp(1.0 + bikeLens * 2.6, 0.4, 3.0) + uBikeSky * (max(bikeLens, 0.0) * 0.045);
  bikeCoat = clamp(max(max(coat, film * 0.85), water.z), 0.0, 1.0);
  bikeCoatRoughness = mix(mix(0.14, 0.055, film) + 0.4 * smoothstep(0.35, 0.1, vBikeSurface.w), mix(0.03, 0.2, smoothstep(0.0003, 0.0016, footprint)), water.z);
  tint *= 1.0 - 0.2 * water.z;
#else
  slope = mix(slope * mix(1.0, 0.5, film), water.xy * 1.15, water.z);
  normal = bikePerturb(-vViewPosition, normal, vBikeUv, slope, faceDirection);
  normal = mix(normal, bikeFacing(normal, toEye), water.z * step(0.0, facing));
  rough = mix(rough, rough * 0.5 + 0.03, film * (1.0 - 0.5 * metal));
  rough = mix(rough, 0.16, coat * 0.75);
  rough = mix(rough, mix(0.05, 0.22, smoothstep(0.0003, 0.0016, footprint)), water.z * 0.94);
  tint *= 1.0 - 0.28 * water.z;
#endif

  if (glow == ${Glow.Tail}) bikeGlow = vec3(1.0, 0.035, 0.012) * uBikeTail * (vBikeTint.a > 0.2 ? 1.0 : 0.35);
  if (glow == ${Glow.Ring}) bikeGlow = vec3(0.93, 0.97, 1.0) * uBikeRing;
  if (glow == ${Glow.Lamp}) bikeGlow = vec3(1.0, 0.96, 0.88) * uBikeLamp * (0.05 + pow(max(dot(normal, normalize(vViewPosition)), 0.0), 5.0));

  diffuseColor.rgb = tint;
  roughnessFactor = rough;
  metalnessFactor = metal;
#else
  vec4 water = bikeWater(up, exposure * clamp(uBikeWet * 0.55 + uBikeRain * 0.5, 0.0, 1.0));
  vec2 dial = vec2(vBikePoint.x - ${glsl(BIKE.gaugeCenter.x)}, dot(vBikePoint - ${point(BIKE.gaugeCenter)}, vec3(0.0, 0.7848, -0.6198)));
  bool gauge = vBikePoint.z > -0.6;
  float crack = gauge ? bikeCracks(dial - vec2(0.031, 0.014), uBikeCrack.x, 0.06) : bikeCracks(vBikePoint.xy - vec2(0.022, 0.905), uBikeCrack.y, 0.09);
  normal = bikePerturb(-vViewPosition, normal, vBikeUv, water.xy * 0.8 * water.z + vec2(crack * 0.6, crack * 0.4), faceDirection);
  roughnessFactor = mix(roughnessFactor, 0.4, crack);
  bikeGlow = uBikeSky * crack * 0.42;

  if (gauge) {
    vec3 toEye = normalize(vViewPosition);
    float grazing = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 2.0);
    float wiped = texture2D(uBikeDetail, vec2(dot(dial, vec2(0.93, 0.36)) * 3.0, dot(dial, vec2(-0.36, 0.93)) * 14.0) + 0.2).a;
    float smear = texture2D(uBikeDetail, dial * 7.0 + 0.3).b;
    bikeGlow += uBikeGlare * (0.35 + 1.5 * grazing) * (0.55 + 0.6 * smear + 0.35 * wiped * smear);
    roughnessFactor += 0.1 * smear * wiped;
  }
#endif
}`;

const FRAGMENT_COAT = `
#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
clearcoatNormal = bikeCoatNormal;
#endif`;

const FRAGMENT_GLOW = `
#include <emissivemap_fragment>
totalEmissiveRadiance += bikeGlow;`;

const FRAGMENT_LIGHTS = `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat = bikeCoat;
material.clearcoatRoughness = max(bikeCoatRoughness, 0.03);
#endif`;

const FRAGMENT_LIMIT = `
#include <lights_fragment_end>
#ifdef BIKE_PALETTE
float bikeCovered = bikeContact(vBikePoint);
reflectedLight.directDiffuse *= bikeCovered;
reflectedLight.indirectDiffuse *= bikeCovered;
reflectedLight.directSpecular *= bikeCovered;
reflectedLight.indirectSpecular *= bikeCovered;
#endif
vec3 bikeGlint = (vec3(0.02) + uBikeSun * 1.1) * mix(4.0, 0.3, min(bikeBead * 4.0, 1.0));
#ifdef BIKE_PALETTE
bikeGlint *= smoothstep(0.05, 0.6, texture2D(aoMap, vAoMapUv).r) * mix(0.1, 1.0, smoothstep(0.1, 0.5, vBikeSurface.w));
#endif
reflectedLight.directSpecular = min(reflectedLight.directSpecular, bikeGlint);
#ifdef USE_CLEARCOAT
clearcoatSpecularDirect = min(clearcoatSpecularDirect, bikeGlint);
#endif`;

const FRAGMENT_OUTPUT = `
#ifdef BIKE_PALETTE
#ifdef HAUNTED
float mirrorFoot = max(fwidth(vBikePoint.x), fwidth(vBikePoint.y));
#endif
if (int(vBikeExtra.w + 0.5) == ${Glow.Mirror} && uBikeSceneReady > 0.5) {
  vec3 mirrorFace = normal;
#ifdef USE_CLEARCOAT
  mirrorFace = normalize(mix(normal, bikeCoatNormal, bikeBead * 0.85 * (1.0 - uRear.z)));
#else
  if (uRear.z > 0.0) mirrorFace = normalize(mix(normal, bikeCoatNormal, uRear.z));
#endif
#ifdef HAUNTED
  float mirrorSide = sign(vBikePoint.x);
  vec2 mirrorPane = vec2((vBikePoint.x - ${glsl(BIKE.mirrorCenter.x)} * mirrorSide) * mirrorSide, vBikePoint.y - ${glsl(BIKE.mirrorCenter.y)});
  float mirrorHurt = mirrorSide < 0.0 ? uBikeShard.x : uBikeShard.y;
  float mirrorCrack = 0.0;

  if (mirrorHurt > 0.02) {
    vec2 struck = mirrorPane - vec2(0.021, 0.008);
    mirrorCrack = mirrorCracks(struck, mirrorHurt, 0.085, mirrorFoot);
    float shardTurn = floor((atan(struck.y, struck.x) + 0.2) / 0.698);
    float shardRing = step(0.0145, length(struck));
    vec2 shardTilt = vec2(bikeHash(vec2(shardTurn, shardRing) + 3.1), bikeHash(vec2(shardRing, shardTurn) + 7.7)) - 0.5;
    mirrorFace = normalize(mirrorFace + (viewMatrix * vec4(shardTilt, 0.0, 0.0)).xyz * 0.13 * mirrorHurt);
  }
#endif
  vec3 mirrorNormal = transformDirectionByInverseViewMatrix(mirrorFace, viewMatrix);
  vec3 mirrorEye = transformDirectionByInverseViewMatrix(normalize(vViewPosition), viewMatrix);
  vec3 behind = reflect(-mirrorEye, mirrorNormal);
  vec3 ahead = normalize(vec3(-viewMatrix[0][2], 0.0, -viewMatrix[2][2]) + 1e-5);
  vec3 seen;

  if (uBikeMirrorReady > 0.5) {
    behind -= mirrorEye * (length(vViewPosition) * uRear.x);
    vec4 clip = uBikeMirrorMatrix * vec4(behind, 0.0);
    vec2 spot = clip.xy / max(clip.w, 0.05) * 0.5 + 0.5;
    seen = textureLod(uBikeMirror, clamp(spot, vec2(0.004), vec2(0.996)), 0.0).rgb;

    if (uRear.w > 0.0) {
      vec2 rim = smoothstep(vec2(0.0), vec2(0.025), spot) * smoothstep(vec2(0.0), vec2(0.025), 1.0 - spot);
#ifdef HAUNTED
      seen = mix(uBikeSky * 0.02, seen, rim.x * rim.y);
#else
      seen = mix(uBikeSky * 0.55, seen, rim.x * rim.y);
#endif
    }
  } else {
    behind -= 2.0 * min(dot(behind, ahead), 0.0) * ahead;
    vec4 clip = projectionMatrix * vec4((viewMatrix * vec4(behind, 0.0)).xyz, 1.0);
    vec2 spot = clamp(clip.xy / max(clip.w, 0.05) * 0.5 + 0.5, vec2(0.015), vec2(0.985));
    seen = textureLod(uBikeScene, spot, 1.6).rgb * 0.5 + textureLod(uBikeScene, spot, 3.0).rgb * 0.5;
  }

#ifdef HAUNTED
  vec2 mirrorDust = vBikePoint.xy * 46.0;
  seen += vec3(1.0, 0.045, 0.014) * uBikeStop * 0.004 * smoothstep(0.02, -0.036, mirrorPane.y);
  float mirrorMist = mirrorSide < 0.0 ? uBikeBreath.x : uBikeBreath.y;
  mirrorMist *= smoothstep(1.15, 0.2, length((mirrorPane + vec2(0.012, 0.008)) / vec2(0.05, 0.034)) + (bikeNoise(mirrorDust) - 0.5) * 0.5);
  seen = mix(seen, uBikeSky * 0.27 + seen * 0.25, mirrorMist);
  outgoingLight = seen * uRear.y * (1.0 - 0.9 * mirrorCrack) + uBikeSky * mirrorCrack * 0.3 + outgoingLight * mix(0.02, 0.12, min(bikeBead * 4.0, 1.0));
#else
  outgoingLight = seen * uRear.y + outgoingLight * mix(0.02, 0.12, min(bikeBead * 4.0, 1.0));
#endif
}
#endif
#ifdef BIKE_STATUS
float bikeLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
float bikeRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
outgoingLight = mix(outgoingLight, vBikeZone.rgb * (0.16 + 1.5 * bikeLuma + 0.5 * bikeRim), vBikeZone.a) * vBikeShade;
#endif
#include <opaque_fragment>`;

const dress = (material: MeshStandardMaterial, uniforms: BikeUniforms, defines: string[], status?: StatusUniforms): void => {
  material.defines = { ...material.defines };

  for (const define of defines) {
    material.defines[define] = '';
  }

  if (!status) material.defines.SUNLIT = '';

  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms): void => {
    Object.assign(shader.uniforms, atmosphere, uniforms, { uBikeSky: atmosphere.uAmbientSky, uBikeSun: atmosphere.uSunColor }, status);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_HEAD)
      .replace('#include <beginnormal_vertex>', VERTEX_NORMAL)
      .replace('#include <begin_vertex>', VERTEX_POSITION);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_HEAD)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <clearcoat_normal_fragment_maps>', FRAGMENT_COAT)
      .replace('#include <emissivemap_fragment>', FRAGMENT_GLOW)
      .replace('#include <lights_physical_fragment>', FRAGMENT_LIGHTS)
      .replace('#include <lights_fragment_end>', FRAGMENT_LIMIT)
      .replace('#include <opaque_fragment>', FRAGMENT_OUTPUT);
  };
  material.customProgramCacheKey = (): string => `bike-${defines.join('-')}`;
};

export const createSurfaceMaterial = (uniforms: BikeUniforms, quality: Quality, cable: boolean, status?: StatusUniforms): MeshStandardMaterial => {
  const material = quality >= Quality.High ? new MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.1 }) : new MeshStandardMaterial();
  const defines = ['BIKE_PALETTE'];

  if (cable) defines.push('BIKE_CABLE');
  if (quality >= Quality.Ultra) defines.push('BIKE_ULTRA');
  if (status) defines.push('BIKE_STATUS');

  dress(material, uniforms, defines, status);
  if (!status) underChase(material);

  return material;
};

export const createGlassMaterial = (uniforms: BikeUniforms, status?: StatusUniforms): MeshStandardMaterial => {
  const material = new MeshStandardMaterial({
    color: 0x000000,
    roughness: 0.05,
    metalness: 0,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    envMapIntensity: 0.8,
  });
  dress(material, uniforms, status ? ['BIKE_GLASS', 'BIKE_STATUS'] : ['BIKE_GLASS'], status);

  return material;
};

export const createDepthMaterial = (uniforms: BikeUniforms, cable: boolean): MeshDepthMaterial => {
  const material = new MeshDepthMaterial();
  const defines = cable ? { BIKE_CABLE: '' } : {};
  material.defines = defines;

  material.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_HEAD)
      .replace('#include <begin_vertex>', `vec3 objectNormal = normal;\n${VERTEX_NORMAL.replace('#include <beginnormal_vertex>', '')}\n${VERTEX_POSITION}`);
  };
  material.customProgramCacheKey = (): string => (cable ? 'bike-depth-cable' : 'bike-depth');

  return material;
};
