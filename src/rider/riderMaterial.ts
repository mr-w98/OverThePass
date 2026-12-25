import {
  Color,
  DataTexture,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  RGBAFormat,
  RepeatWrapping,
  ShaderChunk,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { hash2 } from '../core/math';
import { atmosphere, installAtmosphere } from '../render/atmosphere';
import { CONTACT_PARS, type ContactUniforms } from './gloveContact';
import { FLEX_COUNT } from './gloveFolds';

export interface RiderUniforms {
  uRiderWet: { value: number };
  uRiderTime: { value: number };
  uRiderDirt: { value: number };
  uRiderScuff: { value: number };
  uRiderEye: { value: number };
  uRiderRidge: { value: number };
  uRiderDust: { value: number };
  uWeave: { value: Texture };
  uGrain: { value: Texture };
}

export interface DryLeather {
  tone: number;
  deep: number;
  thread: number;
  cuff: number;
  roughness: number;
  grain: number;
  relief: number;
  polish: number;
}

export interface GarmentOptions {
  color: Texture;
  normal: Texture;
  orm: Texture;
  wear: Texture;
  palm: number;
  leather: DryLeather | null;
  sheen: number;
  sheenColor: Color;
  weaveScale: number;
  beadScale: number;
  contact: ContactUniforms | null;
  eyeRoom: IUniform<number> | null;
}

const RELIEF_SIZE = 256;
const WEAVE_THREADS = 16;
const GRAIN_CELLS = 26;

const reliefTexture = (height: Float32Array, size: number, strength: number): DataTexture => {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number): number => height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const length = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round(((dx / length) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((dy / length) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(Math.min(1, at(x, y)) * 255);
      data[i + 3] = 255;
    }
  }

  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
};

const createWeave = (): DataTexture => {
  const height = new Float32Array(RELIEF_SIZE * RELIEF_SIZE);
  const cell = RELIEF_SIZE / WEAVE_THREADS;

  for (let y = 0; y < RELIEF_SIZE; y++) {
    for (let x = 0; x < RELIEF_SIZE; x++) {
      const fx = ((x % cell) + 0.5) / cell;
      const fy = ((y % cell) + 0.5) / cell;
      const over = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
      const across = over ? fx : fy;
      const along = over ? fy : fx;
      const thread = Math.sqrt(Math.max(0, 1 - (across * 2 - 1) ** 2)) * (0.55 + 0.45 * Math.sin(Math.PI * along));
      const fibre = 0.06 * Math.sin((across * 5 + along * 1.4) * Math.PI * 2);
      height[y * RELIEF_SIZE + x] = thread + fibre;
    }
  }

  return reliefTexture(height, RELIEF_SIZE, 2.2);
};

const createGrain = (): DataTexture => {
  const height = new Float32Array(RELIEF_SIZE * RELIEF_SIZE);
  const cell = RELIEF_SIZE / GRAIN_CELLS;
  const seeds = Float32Array.from({ length: GRAIN_CELLS * GRAIN_CELLS * 2 }, (_, i) => {
    return hash2(i % 97, Math.floor(i / 97), 641);
  });

  for (let y = 0; y < RELIEF_SIZE; y++) {
    for (let x = 0; x < RELIEF_SIZE; x++) {
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      let nearest = 9;
      let second = 9;

      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const at = (((cy + j + GRAIN_CELLS) % GRAIN_CELLS) * GRAIN_CELLS + ((cx + i + GRAIN_CELLS) % GRAIN_CELLS)) * 2;
          const gap = Math.hypot(cx + i + 0.1 + 0.8 * seeds[at] - x / cell, cy + j + 0.1 + 0.8 * seeds[at + 1] - y / cell);

          if (gap < nearest) {
            second = nearest;
            nearest = gap;
          } else if (gap < second) {
            second = gap;
          }
        }
      }

      height[y * RELIEF_SIZE + x] = Math.min(1, Math.sqrt(Math.max(0, second - nearest)) * 1.25);
    }
  }

  return reliefTexture(height, RELIEF_SIZE, 1.5);
};

const PARS = /* glsl */ `
uniform float uRiderWet;
uniform float uRiderTime;
uniform float uRiderDirt;
uniform float uRiderScuff;
uniform float uWeaveScale;
uniform float uBeadScale;
uniform float uRiderRidge;
uniform float uRiderDust;
uniform float uRiderPalm;
uniform vec4 uDryTone;
uniform vec3 uDryDeep;
uniform vec3 uDryThread;
uniform vec3 uDryCuff;
uniform vec4 uDryFeel;
uniform sampler2D uWear;
uniform sampler2D uWeave;
uniform sampler2D uGrain;
varying vec3 vBind;
varying vec2 vMetres;
#ifdef RIDER_HAND
uniform float uGripPress[2];
varying vec4 vFold;
varying vec4 vCrush;
varying vec2 vHold;
#endif

float riderHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float riderNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(riderHash(i), riderHash(i + vec2(1.0, 0.0)), f.x), mix(riderHash(i + vec2(0.0, 1.0)), riderHash(i + vec2(1.0)), f.x), f.y);
}

vec3 riderBead(vec2 metres, float size, float seed) {
  vec2 cell = metres / size;
  vec2 id = floor(cell);
  float phase = uRiderTime * 0.07 + riderHash(id + seed) * 17.0;
  float cycle = floor(phase);
  float age = fract(phase);
  vec2 pick = vec2(riderHash(id + seed + cycle * 1.7), riderHash(id.yx + seed * 2.0 + cycle * 2.3));
  float radius = mix(0.1, 0.27, pick.x) * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.8, 1.0, age));
  vec2 offset = fract(cell) - (0.3 + 0.4 * pick.yx);
  float reach = length(offset) / max(radius, 0.001);
  float inside = 1.0 - smoothstep(0.78, 1.0, reach);
  float present = step(riderHash(id * 1.3 + seed + 9.0 + cycle), 0.62);
  float footprint = max(length(dFdx(metres)), length(dFdy(metres))) / size;
  return vec3(offset / max(radius, 0.001) * inside, inside) * present * (1.0 - smoothstep(0.16, 0.34, footprint));
}

#ifdef RIDER_HAND
vec2 riderCrease(float along, vec2 metres, float seed, float squeeze) {
  float wander = riderNoise(metres * 95.0 + seed) * 1.5 + riderNoise(metres * 260.0 + seed) * 0.45;
  float row = along * mix(330.0, 430.0, squeeze) + wander + seed * 0.37;
  float line = floor(row);
  float away = fract(row) - 0.5;
  float sharp = mix(26.0, 60.0, squeeze);
  float deep = mix(0.15, 1.0, riderHash(vec2(line, seed))) * smoothstep(0.22, 0.62, riderNoise(metres * 70.0 + vec2(line * 3.7, seed)));
  float groove = exp(-away * away * sharp) * deep * (1.0 - smoothstep(0.22, 0.5, fwidth(row)));
  return vec2(away * groove * sqrt(sharp), groove);
}

float riderBuckle(vec2 metres, float seed) {
  vec2 bent = metres + (riderNoise(metres * 31.0 + seed) - 0.5) * 0.012;
  float turn = 0.35 + seed * 0.045 + riderNoise(metres * 16.0 + seed) * 0.9;
  vec2 along = vec2(cos(turn), sin(turn));
  float ridge = riderNoise(vec2(dot(bent, along) * 104.0, dot(bent, vec2(-along.y, along.x)) * 34.0) + seed);
  return ridge * ridge * smoothstep(0.3, 0.72, riderNoise(metres * 27.0 - seed));
}
#endif
`;

const HAND_VERTEX = /* glsl */ `
#ifdef RIDER_HAND
float riderSide = position.x < 0.0 ? 0.0 : 1.0;
float riderTurn = uFlex[int(riderFold.z) + int(riderSide) * ${FLEX_COUNT}];
vFold = vec4(riderFold.x, clamp(-riderFold.y * riderTurn, -1.0, 1.0), cos(riderFold.w), sin(riderFold.w));
vec3 riderFace = normalize(objectNormal);
vec4 riderCrush;
vec3 riderBefore = transformed;
float riderTouch = riderContact(transformed, riderFace, position.x, riderCrush);
vNormal = normalize(normalMatrix * riderFace);
vHold = vec2(riderTouch, fract(riderFold.z) / 0.9);
vec3 riderAcross = normalize(objectTangent);
vec3 riderDown = cross(riderFace, riderAcross) * tangent.w;
vec3 riderFrom = riderBefore - uGripAt[int(riderSide)];
riderFrom -= uGripAxis[int(riderSide)] * dot(riderFrom, uGripAxis[int(riderSide)]);
vCrush = vec4(length(riderFrom), riderCrush.w, dot(riderCrush.xyz, riderAcross), dot(riderCrush.xyz, riderDown));
#endif`;

export const createGarmentMaterial = (options: GarmentOptions, shared: RiderUniforms): MeshPhysicalMaterial => {
  installAtmosphere();

  const material = new MeshPhysicalMaterial({
    map: options.color,
    normalMap: options.normal,
    normalScale: new Vector2(1, 1),
    roughnessMap: options.orm,
    aoMap: options.orm,
    aoMapIntensity: 1,
    roughness: 1,
    metalness: 0,
    sheen: options.sheen,
    sheenColor: options.sheenColor,
    sheenRoughness: 0.55,
    clearcoat: 1,
    clearcoatRoughness: 0.2,
  });

  const { leather } = options;
  const tone = new Color(leather?.tone ?? 0xffffff);
  const deep = new Color(leather?.deep ?? 0xffffff);
  const thread = new Color(leather?.thread ?? 0xffffff);
  const cuff = new Color(leather?.cuff ?? 0xffffff);

  const own = {
    uWeaveScale: { value: options.weaveScale },
    uBeadScale: { value: options.beadScale },
    uRiderPalm: { value: options.palm },
    uWear: { value: options.wear },
    uDryTone: { value: new Vector4(tone.r, tone.g, tone.b, leather ? 1 : 0) },
    uDryDeep: { value: new Vector3(deep.r, deep.g, deep.b) },
    uDryThread: { value: new Vector3(thread.r, thread.g, thread.b) },
    uDryCuff: { value: new Vector3(cuff.r, cuff.g, cuff.b) },
    uDryFeel: { value: new Vector4(leather?.roughness ?? 0.6, leather?.grain ?? 0, leather?.relief ?? 1, leather?.polish ?? 0) },
  };

  material.defines = { ...material.defines, SUNLIT: '', ...(options.contact ? { RIDER_HAND: '' } : {}) };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphere, shared, own, options.contact);
    if (options.eyeRoom) shader.uniforms.uRiderEye = options.eyeRoom;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uRiderEye;
attribute vec2 riderMetres;
varying vec3 vBind;
varying vec2 vMetres;
#ifdef RIDER_HAND
attribute vec4 riderFold;
uniform float uFlex[${FLEX_COUNT * 2}];
varying vec4 vFold;
varying vec4 vCrush;
varying vec2 vHold;
${CONTACT_PARS}
#endif`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;\nvMetres = riderMetres * 4.0;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>\n${HAND_VERTEX}`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float riderNear = length(mvPosition.xyz);

        if (riderNear < uRiderEye) {
          mvPosition.xyz *= uRiderEye / max(riderNear, 0.0001);
          gl_Position = projectionMatrix * mvPosition;
        }`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace(
        '#include <map_fragment>',
        `vec2 riderUv = vMapUv;
        float riderSide = step(0.0, vBind.x);
        float riderRelief = 1.0;
        float riderTight = 0.0;
        float riderTouch = 0.0;
        float riderPleat = 0.0;
        #ifdef RIDER_HAND
        float riderBare = uRiderRidge * smoothstep(0.13, 0.33, vHold.y);
        riderPleat = smoothstep(0.5, 0.84, vHold.y) * (1.0 - uRiderRidge);
        riderTight = vFold.y;
        riderTouch = vHold.x;
        vec2 riderPlace = vMapUv + riderSide * vec2(0.413, 0.271);
        riderUv.x += riderPleat * ((riderNoise(riderPlace * vec2(19.0, 9.0)) - 0.5) * 0.038 + (riderNoise(riderPlace * vec2(41.0, 24.0) + 5.0) - 0.5) * 0.007);
        #endif
        diffuseColor *= texture2D(map, riderUv);
        vec3 riderOrm = texture2D(aoMap, riderUv).rgb;
        #ifdef RIDER_HAND
        if (uGripPress[0] + uGripPress[1] <= 0.0) riderOrm.r = max(riderOrm.r, 0.45 + 0.55 * riderOrm.r);
        #endif
        vec3 riderWear = texture2D(uWear, riderUv).rgb;
        #ifdef RIDER_HAND
        float riderVary = smoothstep(0.24, 0.72, riderNoise(vMetres * 62.0 + riderSide * 19.0) * 0.65 + riderNoise(vMetres * 165.0 + riderSide * 7.0) * 0.35);
        float riderRib = smoothstep(0.3, 0.68, riderNoise(vec2(riderUv.x * 63.0 + riderSide * 23.0, vMapUv.y * 15.0 + riderSide * 3.0)));
        riderRelief = mix(mix(0.5, 1.2, riderVary), mix(0.04, 0.6, riderRib), riderPleat);
        riderRelief *= riderTight > 0.0 ? 1.0 + mix(0.75, 0.3, riderPleat) * riderTight : 1.0 + 0.62 * riderTight;
        riderRelief = mix(riderRelief, 1.0, clamp(max(riderWear.r, riderWear.b) * 1.6, 0.0, 1.0));
        riderRelief *= 1.0 - 0.93 * riderBare;
        riderWear *= 1.0 - riderBare;
        riderOrm.r = mix(riderOrm.r, 1.0, riderBare);
        riderWear.g *= clamp(riderRelief, 0.0, 1.25);
        riderOrm.r = mix(riderOrm.r, 1.0, 0.7 * riderPleat * (1.0 - clamp(riderRelief, 0.0, 1.0)));
        vec2 riderFolds = riderCrease(vFold.x, vMetres, 3.0 + riderSide * 11.0, clamp(riderTight, 0.0, 1.0)) * clamp(riderTight * 1.7, 0.0, 1.0) * (1.0 - riderPleat) * (1.0 - riderWear.b);
        vec2 riderPinch = vCrush.y > 0.02 ? riderCrease(vCrush.x * 0.8, vMetres, 29.0 + riderSide * 5.0, vCrush.y) * vCrush.y * (1.0 - riderWear.b) : vec2(0.0);
        float riderDeep = max(riderFolds.y, riderPinch.y);
        riderWear.g = max(riderWear.g, riderDeep * 0.55);
        riderOrm.r *= 1.0 - 0.35 * riderDeep;
        #endif
        float riderCloth = riderOrm.b;
        float riderGloss = riderOrm.g;
        float riderShell = smoothstep(0.15, 0.04, riderCloth);
        float riderWoven = smoothstep(0.8, 0.94, riderCloth);
        float riderRubber = smoothstep(0.34, 0.42, riderCloth) * smoothstep(0.62, 0.52, riderCloth);
        float riderHide = smoothstep(0.42, 0.5, riderGloss) * smoothstep(0.42, 0.3, riderCloth) * smoothstep(0.04, 0.14, riderCloth);
        vec2 riderMetres = vMetres + step(0.15, vBind.x) * vec2(0.373, 0.617);
        float riderFoot = max(length(dFdx(vMetres)), length(dFdy(vMetres)));
        vec3 riderUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        float riderFacing = dot(normalize(vNormal), riderUp);
        float riderPatch = riderNoise(riderMetres * 34.0 + 7.0) * 0.6 + riderNoise(riderMetres * 90.0) * 0.4;
        float riderLow = smoothstep(1.25, 0.45, vBind.y);
        float riderMess = riderNoise(vBind.xy * 9.0 + vBind.z * 5.0) * 0.5 + riderNoise(vBind.zy * 23.0 + vBind.x * 11.0) * 0.32 + riderNoise(riderMetres * 210.0) * 0.18;
        float riderSoak = 0.0;
        float riderFilm = 0.0;
        float riderPool = 0.0;
        float riderDry = 0.0;
        vec3 riderBeads = vec3(0.0);

        if (uRiderRidge > 0.5) {
          riderDry = uDryTone.w;
          float riderTape = step(0.831, vMapUv.x) * step(vMapUv.y, 0.393) * uRiderPalm;
          float riderGauntlet = step(0.6807, vMapUv.x) * step(0.393, vMapUv.y) * uRiderPalm;
          float riderPanel = smoothstep(0.045, 0.07, dot(diffuseColor.rgb, vec3(0.333))) * (1.0 - uRiderPalm);
          float riderBand = max(riderTape, riderGauntlet);
          riderWear *= 1.0 - 0.85 * riderTape;
          float riderShade = riderNoise(riderMetres * 13.0 + 3.0) * 0.45 + riderPatch * 0.4 + riderNoise(riderMetres * 260.0) * 0.15;
          float riderRubbed = smoothstep(0.35, 0.85, riderNoise(vBind.zx * 38.0 + vBind.y * 21.0)) * smoothstep(0.1, 0.8, riderFacing);
          vec3 riderTan = uDryTone.rgb * (0.62 + 0.72 * riderShade) * (1.0 - 0.16 * riderShell * uRiderPalm) * (1.0 + 0.3 * riderPanel);
          riderTan = mix(riderTan, uDryDeep, clamp(riderWear.g * 0.74 + (1.0 - riderOrm.r) * 0.4 + 0.12 * (1.0 - riderRubbed), 0.0, 0.92));
          riderTan = mix(riderTan, riderTan * 1.42 + uDryTone.rgb * 0.1, clamp(riderWear.r * (0.4 + 0.8 * riderPatch) + 0.16 * riderRubbed, 0.0, 1.0));
          riderTan = mix(riderTan, uDryThread, riderWear.b * 0.85);
          riderTan = mix(riderTan, uDryCuff * (0.75 + 0.5 * riderNoise(riderMetres * 700.0)), riderBand);
          diffuseColor.rgb = mix(diffuseColor.rgb, riderTan, riderDry);
          riderGloss = mix(max(riderGloss, 0.5), uDryFeel.x + 0.2 * (riderShade - 0.5) + 0.12 * riderWear.r - 0.08 * riderRubbed + 0.3 * riderBand, riderDry);
          riderCloth = mix(riderCloth, 0.12 + 0.8 * riderBand, riderDry);
          riderHide = mix(riderHide, 1.0 - riderBand, riderDry);
          float riderSpeck = smoothstep(0.62, 0.9, riderNoise(riderMetres * 1500.0)) * (1.0 - smoothstep(0.0002, 0.0005, riderFoot));
          float riderSettle = uRiderDust * (1.0 - 0.72 * uDryFeel.w) * (1.0 - 0.7 * riderBand) * (0.1 + 0.24 * smoothstep(-0.1, 0.9, riderFacing) * riderPatch + 0.32 * riderWear.g * smoothstep(-0.2, 0.5, riderFacing) + mix(0.12, 0.34, uRiderPalm) * riderSpeck);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.37, 0.262, 0.158), clamp(riderSettle, 0.0, 0.5));
          riderGloss = mix(riderGloss, 0.92, clamp(riderSettle * 0.8, 0.0, 0.6));
        } else if (uRiderWet > 0.001) {
          diffuseColor.rgb *= 0.74;
          float riderRun = riderNoise(vec2(vBind.x * 75.0 + vBind.z * 60.0, vBind.y * 16.0 + uRiderTime * 0.22));
          float riderHeld = 1.0 - 0.72 * uRiderPalm * smoothstep(0.5, 0.2, riderOrm.r);
          riderSoak = uRiderWet * mix(0.45, 1.0, smoothstep(-0.5, 0.45, riderFacing)) * mix(0.75, 1.0, riderOrm.r) * riderHeld;
          riderPool = uRiderWet * riderHeld * smoothstep(-0.05, 0.6, riderFacing) * smoothstep(0.18, 0.7, riderWear.g) * (1.0 - 0.7 * riderWoven);
          riderFilm = uRiderWet * smoothstep(0.42, 0.78, riderPatch * 0.62 + riderRun * 0.38 + 0.22 * riderFacing) * riderOrm.r * riderHeld;
          riderFilm *= mix(1.0, 0.1, riderWoven) * (1.0 - 0.6 * riderRubber);
          riderFilm = max(riderFilm, riderPool * 0.9);
          riderBeads = riderBead(riderMetres, 0.0056 * uBeadScale, 3.0) * (1.0 - riderCloth) * (1.0 - 0.5 * riderRubber) + riderBead(riderMetres + 0.013, 0.0031 * uBeadScale, 11.0) * mix(0.78, 0.2, riderCloth);
          riderBeads *= uRiderWet * smoothstep(-0.25, 0.35, riderFacing) * riderHeld * (1.0 - riderWear.b) * (1.0 - riderPool);
        }

        float riderMud = smoothstep(1.02 - uRiderDirt * 0.72, 1.16 - uRiderDirt * 0.62, riderMess + 0.26 * riderLow + 0.12 * (1.0 - riderOrm.r));
        float riderScrape = riderNoise(vec2(dot(vBind, vec3(150.0, 40.0, 60.0)), dot(vBind, vec3(9.0, 21.0, -14.0))));
        float riderWorn = uRiderScuff * smoothstep(0.52, 0.86, riderScrape * 0.66 + riderMess * 0.5) * smoothstep(0.55, 0.95, riderOrm.r);
        diffuseColor.rgb = mix(diffuseColor.rgb, max(diffuseColor.rgb * 1.7, vec3(0.085, 0.084, 0.08)), riderWorn * 0.75);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.105, 0.082, 0.056), vec3(0.062, 0.05, 0.035), riderMess) * (1.0 + 1.6 * uRiderRidge), riderMud * 0.9);
        riderSoak = mix(riderSoak, uRiderWet, riderMud);
        riderFilm *= 1.0 - 0.6 * riderMud;
        riderBeads *= 1.0 - riderMud;
        diffuseColor.rgb *= (1.0 - 0.32 * riderWear.g) * (1.0 - 0.58 * riderTouch);
        diffuseColor.rgb *= mix(1.0, mix(mix(0.8, 0.96, riderShell), 0.6, riderWoven), riderSoak);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness * riderGloss;
        float riderSlick = mix(mix(0.27, 0.78, riderWoven), 0.13, riderShell);
        riderSlick = mix(mix(riderSlick, 0.56, riderRubber), 0.74, riderWear.b);
        roughnessFactor = mix(roughnessFactor, min(roughnessFactor, riderSlick), riderSoak * 0.85);
        roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.62), max(riderWorn * 0.8, riderMud * 0.7));
        roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.24), riderFilm * 0.6);
        roughnessFactor = mix(roughnessFactor, 0.09, clamp(riderBeads.z, 0.0, 1.0));`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 mapN = texture2D(normalMap, riderUv).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale * (1.0 - 0.45 * riderPool) * riderRelief * mix(1.0, uDryFeel.z, riderDry);
        #ifdef RIDER_HAND
        float riderStep = 0.0011;
        float riderHere = riderBuckle(vMetres, 5.0 + riderSide * 17.0);
        vec2 riderSlope = vec2(riderBuckle(vMetres + vec2(riderStep, 0.0), 5.0 + riderSide * 17.0), riderBuckle(vMetres + vec2(0.0, riderStep), 5.0 + riderSide * 17.0)) - riderHere;
        mapN.xy -= riderSlope * mix(0.7, 1.35, riderDry) * (1.0 - riderShell) * (1.0 - step(0.6807, vMapUv.x)) * (1.0 + riderTight);
        mapN.xy += vFold.zw * (riderFolds.x * 0.62) + vCrush.zw * (riderPinch.x * 0.7);
        #endif
        vec3 riderWeave = texture2D(uWeave, riderMetres * uWeaveScale).xyz;
        float riderThreads = riderCloth * (1.0 - riderDry) * (1.0 - riderRubber);
        mapN.xy += (riderWeave.xy * 2.0 - 1.0) * riderThreads * mix(0.42, 0.26, riderSoak);
        diffuseColor.rgb *= mix(1.0, 0.7 + 0.42 * riderWeave.z, riderThreads * 0.8 * (1.0 - riderMud));
        vec3 riderGrain = texture2D(uGrain, riderMetres * mix(26.0, 34.0, uRiderPalm)).xyz;
        vec3 riderPores = texture2D(uGrain, riderMetres.yx * 71.0 + 0.4).xyz;
        float riderSkin = riderHide * mix(0.34, uDryFeel.y, riderDry);
        mapN.xy += ((riderGrain.xy * 2.0 - 1.0) + (riderPores.xy * 2.0 - 1.0) * 0.45) * riderSkin;
        diffuseColor.rgb *= mix(1.0, 0.72 + 0.36 * riderGrain.z, riderSkin * mix(1.6, 2.6, riderDry));
        mapN.xy += riderBeads.xy * 0.85;
        normal = normalize(tbn * mapN);
        vec3 riderDx = dFdx(normal);
        vec3 riderDy = dFdy(normal);
        float riderSpread = min(0.5 * (dot(riderDx, riderDx) + dot(riderDy, riderDy)), 0.2);
        roughnessFactor = pow(min(pow(roughnessFactor, 4.0) + riderSpread, 1.0), 0.25);`,
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `vec3 riderFilmNormal = texture2D(normalMap, riderUv).xyz * 2.0 - 1.0;
        riderFilmNormal.xy *= riderRelief;
        riderFilmNormal.xy = riderFilmNormal.xy * mix(0.75, 0.35, riderPool) + riderBeads.xy;
        clearcoatNormal = normalize(tbn * riderFilmNormal);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        material.clearcoat = clamp(riderFilm * 0.55 + riderBeads.z * 0.75 + riderSoak * mix(0.08, 0.015, riderCloth), 0.0, 1.0);
        material.clearcoatRoughness = clamp(mix(0.24, 0.1, riderPool) + riderSpread, 0.05, 1.0);
        material.specularColor = mix(material.specularColor, vec3(0.074, 0.044, 0.029), riderDry * uDryFeel.w * riderHide);
        material.specularColorBlended = material.specularColor;
        material.sheenColor *= (1.0 - 0.7 * riderSoak) * riderCloth * (1.0 - riderMud);`,
      )
      .replace('#include <aomap_fragment>', ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'riderOrm.r * (1.0 - 0.75 * riderTouch)'));
  };

  material.customProgramCacheKey = () => (options.contact ? 'rider-glove' : 'rider-garment');

  return material;
};

export const createRiderUniforms = (): RiderUniforms => {
  return {
    uRiderWet: { value: 1 },
    uRiderTime: { value: 0 },
    uRiderDirt: { value: 0 },
    uRiderScuff: { value: 0 },
    uRiderEye: { value: 0 },
    uRiderRidge: { value: 0 },
    uRiderDust: { value: 0 },
    uWeave: { value: createWeave() },
    uGrain: { value: createGrain() },
  };
};
