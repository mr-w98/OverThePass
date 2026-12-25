import { DataTexture, FogExp2, LinearFilter, LinearMipmapLinearFilter, type Material, Matrix4, type Object3D, RepeatWrapping, RGBAFormat, ShaderChunk, ShaderMaterial, type ShaderMaterialParameters, type Texture, UnsignedByteType, Vector2, Vector3, Vector4, type WebGLProgramParametersWithUniforms } from 'three';
import type { WeatherState } from '../core/types';
import { hash2, lerp, saturate } from '../core/math';
import { SUN_PATH } from '../world/terrain/landLight';
import { LAMP_SURFACE, LAMPS, lampUniforms } from './lamps';

const NOISE_SIZE = 256;

const tiled = (x: number, y: number, cells: number, seed: number): number => {
  const px = (x / NOISE_SIZE) * cells;
  const py = (y / NOISE_SIZE) * cells;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const at = (cx: number, cy: number): number => hash2(((cx % cells) + cells) % cells, ((cy % cells) + cells) % cells, seed);

  return lerp(lerp(at(ix, iy), at(ix + 1, iy), ux), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), ux), uy);
};

const tiledFbm = (x: number, y: number, cells: number, octaves: number, seed: number): number => {
  let sum = 0;
  let total = 0;
  let amplitude = 0.5;

  for (let i = 0; i < octaves; i++) {
    sum += tiled(x, y, cells << i, seed + i) * amplitude;
    total += amplitude;
    amplitude *= 0.52;
  }

  return sum / total;
};

const noiseBytes = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);

const createNoiseTexture = (): DataTexture => {
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);

  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const at = (y * NOISE_SIZE + x) * 4;
      data[at] = saturate((tiledFbm(x, y, 4, 5, 11) - 0.5) * 1.9 + 0.5) * 255;
      data[at + 1] = saturate((tiledFbm(x, y, 8, 4, 31) - 0.5) * 1.8 + 0.5) * 255;
      data[at + 2] = saturate((tiledFbm(x, y, 32, 3, 51) - 0.5) * 1.7 + 0.5) * 255;
      data[at + 3] = hash2(x, y, 77) * 255;
    }
  }

  noiseBytes.set(data);
  const texture = new DataTexture(data, NOISE_SIZE, NOISE_SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  return texture;
};

export const noiseTexel = (u: number, v: number, channel: number): number => {
  const x = u * NOISE_SIZE - 0.5;
  const y = v * NOISE_SIZE - 0.5;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const at = (i: number, j: number): number => noiseBytes[(((iy + j) & (NOISE_SIZE - 1)) * NOISE_SIZE + ((ix + i) & (NOISE_SIZE - 1))) * 4 + channel];

  return lerp(lerp(at(0, 0), at(1, 0), x - ix), lerp(at(0, 1), at(1, 1), x - ix), y - iy) / 255;
};

export const frameIndex = { value: 0 };

export const DITHER = /* glsl */ `
uniform float uFrame;

bool dissolved(float shown) {
  if (shown >= 1.0) return false;

  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.0), vec2(0.06711056, 0.00583715))));

  return shown >= 0.0 ? grain >= shown : grain < -shown;
}
`;

export const atmosphere = {
  uNoise: { value: createNoiseTexture() },
  uTime: { value: 0 },
  uFogDensity: { value: 0.01 },
  uFogDrift: { value: new Vector2() },
  uStorm: { value: 0.3 },
  uRain: { value: 0.3 },
  uFilm: { value: 0.6 },
  uGust: { value: 0 },
  uCanopy: { value: 0 },
  uWind: { value: new Vector3(0, 0, 3) },
  uHorizon: { value: new Vector3(0.5, 0.56, 0.49) },
  uZenith: { value: new Vector3(0.3, 0.39, 0.38) },
  uSunColor: { value: new Vector3(0.1, 0.1, 0.09) },
  uSunDirection: { value: new Vector3(-0.35, 0.42, -0.84).normalize() },
  uAmbientSky: { value: new Vector3(0.45, 0.48, 0.43) },
  uAmbientGround: { value: new Vector3(0.09, 0.09, 0.07) },
  uDusk: { value: 0 },
  uCeiling: { value: null as Texture | null },
  uCeilingFrame: { value: new Vector4() },
  uSunMap: { value: null as Texture | null },
  uSunMatrix: { value: new Matrix4() },
  uSunFocus: { value: new Vector2(0.5, 0.5) },
  uSunReady: { value: 0 },
  uSunlit: { value: 1 },
  uBikeMap: { value: null as Texture | null },
  uBikeMatrix: { value: new Matrix4() },
  uBikeReady: { value: 0 },
  uGloom: { value: 0 },
  uRear: { value: new Vector4(0, 0.84, 0, 0) },
  uScud: { value: 0 },
  uRedMist: { value: new Vector3() },
  uFlash: { value: new Vector4(0, 1, 0, 0) },
  uLowland: { value: new Vector4() },
  ...lampUniforms,
};

type Defined = Material & { defines?: Record<string, unknown> };

const skylit = new Set<Defined>();
const haunted = new Set<Defined>();
let duskNow = 0;
let chaseNow = false;

const underSky = (material: Defined): void => {
  material.defines = { ...material.defines, DUSK: duskNow };
  if (chaseNow) material.defines.CHASE = 1;
  skylit.add(material);
  material.addEventListener('dispose', () => {
    skylit.delete(material);
  });
};

export const underChase = (material: Material): void => {
  const defined = material as Defined;
  if (chaseNow) defined.defines = { ...defined.defines, HAUNTED: 1 };
  haunted.add(defined);
  material.addEventListener('dispose', () => {
    haunted.delete(defined);
  });
};

export const isChased = (): boolean => chaseNow;

export class SkyMaterial extends ShaderMaterial {
  constructor(parameters: ShaderMaterialParameters) {
    super(parameters);
    underSky(this);
  }
}

export const turnSky = (dusk: boolean, chase: boolean): void => {
  duskNow = dusk ? 1 : 0;
  chaseNow = chase;

  for (const material of skylit) {
    const { defines } = material;
    const chased = defines?.CHASE !== undefined;
    if (!defines || (defines.DUSK === duskNow && chased === chaseNow)) continue;

    defines.DUSK = duskNow;

    if (chaseNow) {
      defines.CHASE = 1;
    } else {
      delete defines.CHASE;
    }

    material.needsUpdate = true;
  }

  for (const material of haunted) {
    if ((material.defines?.HAUNTED !== undefined) === chase) continue;

    material.defines = { ...material.defines };

    if (chase) {
      material.defines.HAUNTED = 1;
    } else {
      delete material.defines.HAUNTED;
    }

    material.needsUpdate = true;
  }
};

export const ATMOSPHERE_PARS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uFogDensity;
uniform vec2 uFogDrift;
uniform float uStorm;
uniform float uRain;
uniform float uFilm;
uniform float uGust;
uniform float uCanopy;
uniform vec3 uWind;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunColor;
uniform vec3 uSunDirection;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
#ifdef DUSK
const float uDusk = float(DUSK);
#else
uniform float uDusk;
#endif
#ifdef CHASE
uniform float uScud;
uniform vec3 uRedMist;
uniform vec4 uFlash;
uniform vec4 uLowland;
#endif
${LAMPS}
`;

export const ATMOSPHERE_FUNCTIONS = /* glsl */ `
vec3 duskSky(vec3 dir) {
  float up = clamp(dir.y, 0.0, 1.0);
  float toward = max(dot(dir, uSunDirection), 0.0);
  vec2 level = normalize(dir.xz + 1e-5);
  vec2 sunward = normalize(uSunDirection.xz);
  float around = max(dot(level, sunward), -1.0) * 0.5 + 0.5;
  float blaze = pow(around, 11.0);
  vec3 low = mix(vec3(0.44, 0.44, 0.5), vec3(0.58, 0.54, 0.53), smoothstep(0.1, 0.6, around));
  low = mix(low, vec3(1.95, 1.12, 0.36), blaze);
  vec3 sky = mix(low, mix(uHorizon, vec3(0.98, 0.75, 0.46), blaze), smoothstep(0.02, 0.24, up));
  sky = mix(sky, uZenith, smoothstep(0.12, 0.8, up));
  sky += vec3(1.0, 0.58, 0.18) * (0.32 * pow(toward, 13.0) + 0.7 * pow(toward, 60.0)) * exp(-up * 1.8);

  vec2 plane = dir.xz / (up + 0.14);
  vec2 lean = sunward * 0.42;
  float wisp = textureLod(uNoise, plane * vec2(0.09, 0.31) - uFogDrift * 0.00006 + 0.27, 0.0).g;
  float shred = textureLod(uNoise, plane * vec2(0.17, 0.41) + uFogDrift * 0.00005 + 0.61, 0.0).b;
  float body = textureLod(uNoise, plane * vec2(0.031, 0.094) + uFogDrift * 0.00004 + vec2(0.13, 0.46), 0.0).r * 0.6 + wisp * 0.27 + shred * 0.13;
  float ahead = textureLod(uNoise, (plane + lean) * vec2(0.031, 0.094) + uFogDrift * 0.00004 + vec2(0.13, 0.46), 0.0).r * 0.6 + textureLod(uNoise, (plane + lean) * vec2(0.09, 0.31) - uFogDrift * 0.00006 + 0.27, 0.0).g * 0.27 + shred * 0.13;
  float thin = smoothstep(mix(0.41, 0.48, around), mix(0.62, 0.72, around), body) * smoothstep(0.04, 0.17, up) * (1.0 - smoothstep(0.6, 0.95, up) * 0.6) * 0.8;
  float rim = clamp(0.4 + (body - ahead) * 3.8 - smoothstep(0.52, 0.78, body) * 0.34, 0.0, 1.0);
  vec3 dim = mix(vec3(0.3, 0.325, 0.385), vec3(0.62, 0.51, 0.45), pow(around, 3.0));
  vec3 bright = mix(vec3(0.82, 0.62, 0.5), vec3(1.7, 1.06, 0.58), pow(around, 4.0));
  sky = mix(sky, mix(dim, bright, rim), thin);

  vec2 drift = vec2(asin(clamp(level.x * sunward.y - level.y * sunward.x, -1.0, 1.0)), up - uSunDirection.y);
  float ragged = textureLod(uNoise, drift * vec2(0.62, 1.7) + uFogDrift * 0.00001 + 0.37, 0.0).g * 0.62 + textureLod(uNoise, drift * vec2(1.9, 4.6) + 0.71, 0.0).g * 0.26 + textureLod(uNoise, drift * vec2(5.3, 11.0) + 0.19, 0.0).g * 0.12;
  float heap = 0.0;

  if (around > 0.5) {
    vec2 a = (drift - vec2(0.13, 0.15)) / vec2(0.34, 0.075);
    vec2 b = (drift - vec2(-0.02, 0.07)) / vec2(0.2, 0.032);
    vec2 c = (drift - vec2(-0.62, 0.1)) / vec2(0.16, 0.026);
    vec2 d = (drift - vec2(0.74, 0.17)) / vec2(0.2, 0.03);
    heap = max(max(1.0 - dot(a, a), 1.0 - dot(b, b)), max(1.0 - dot(c, c), 1.0 - dot(d, d)) * 0.8);
    heap = smoothstep(0.0, 0.62, clamp(heap, -1.0, 1.0) * 0.7 + (ragged - 0.46) * 2.3);
  }

  float glare = exp(-dot(drift, drift) * 16.0);
  float edge = heap * (1.0 - heap) * 4.0;
  vec3 mass = mix(vec3(0.5, 0.45, 0.47), vec3(0.8, 0.56, 0.38), glare);
  mass += vec3(0.62, 0.34, 0.14) * smoothstep(0.16, 0.02, drift.y) * (0.35 + glare);
  mass += vec3(2.1, 1.25, 0.56) * edge * glare * 0.55;
  sky = mix(sky, mass, heap * 0.78);
#ifndef SKY_FILL
  sky += vec3(1.0, 0.74, 0.4) * (1.6 * pow(toward, 420.0) + 5.0 * pow(toward, 2600.0) + 26.0 * smoothstep(0.99962, 0.99992, toward)) * (1.0 - heap * 0.76);
#endif

  return sky;
}

vec3 duskHaze(vec3 dir) {
  vec3 level = normalize(vec3(dir.x, 0.018, dir.z));
  float around = max(dot(level, normalize(vec3(uSunDirection.x, 0.0, uSunDirection.z))), 0.0);
  vec3 haze = mix(vec3(0.32, 0.37, 0.46), vec3(1.0, 0.6, 0.26), pow(around, 11.0));
  haze += vec3(0.9, 0.42, 0.08) * pow(around, 50.0);

  return haze * mix(1.0, 0.66, clamp(-dir.y * 3.0, 0.0, 1.0));
}

vec3 wetSky(vec3 dir) {
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uZenith, pow(up, 0.55));

  vec2 plane = dir.xz / (up + 0.22);
  float cloud = textureLod(uNoise, plane * 0.055 + uFogDrift * 0.00035, 1.0).r;
  float wisps = textureLod(uNoise, plane * 0.16 - uFogDrift * 0.0006 + 0.37, 1.5).g;
  float mass = smoothstep(0.25, 0.8, cloud * 0.72 + wisps * 0.28);
  sky *= mix(1.0, mix(0.76, 1.1, mass), smoothstep(0.02, 0.35, up));

  float toward = max(dot(dir, uSunDirection), 0.0);
  float veil = mix(0.55, 1.0, mass);
  sky += uSunColor * (0.32 * toward * toward + 0.6 * pow(toward, 9.0) + 1.6 * pow(toward, 90.0) * veil) * veil;
#ifdef CHASE
  float lit = max(dot(dir, uFlash.xyz), 0.0);
  sky *= 1.0 + uFlash.w * (0.35 + 2.4 * lit * lit * lit * mass);
#endif

  return sky;
}

#ifdef CHASE
vec3 nightSky(vec3 dir) {
  vec3 sky = wetSky(dir);
  float up = max(dir.y, 0.0);
  vec2 plane = dir.xz / (up + 0.09);
  float torn = textureLod(uNoise, plane * vec2(0.031, 0.043) + uFogDrift * 0.0011, 0.0).r * 0.62 + textureLod(uNoise, plane * vec2(0.097, 0.127) + uFogDrift * 0.0017 + 0.21, 0.0).g * 0.38;
  float cover = smoothstep(0.4, 0.62, torn) * smoothstep(0.0, 0.06, up) * (1.0 - smoothstep(0.3, 0.75, up));
  float rim = smoothstep(0.4, 0.49, torn) * (1.0 - smoothstep(0.49, 0.6, torn)) * smoothstep(0.02, 0.1, up);

  sky = sky * (1.0 + uScud * (0.26 * rim - 0.52 * cover)) + uRedMist * exp(-up * 24.0);
  if (uBolt.w > 0.0) sky += boltSky(up, smoothstep(0.36, 0.68, torn));

  return sky;
}
#endif

vec3 stormSky(vec3 dir) {
  vec3 sky;

  if (uDusk > 0.5) {
    sky = duskSky(dir);
  } else {
#ifdef CHASE
    sky = nightSky(dir);
#else
    sky = wetSky(dir);
#endif
  }

  return sky;
}

vec3 wetHaze(vec3 dir) {
#ifdef CHASE
  vec3 haze = nightSky(normalize(vec3(dir.x, max(dir.y, 0.02), dir.z)));
#else
  vec3 flatDir = normalize(vec3(dir.x, max(dir.y, 0.015) * 0.8 + 0.05, dir.z));
  vec3 haze = wetSky(flatDir);
#endif
  float below = clamp(-dir.y * 2.2, 0.0, 1.0);

  return haze * mix(1.0, 0.8, below) * mix(1.0, 0.84, uCanopy);
}

vec3 stormHaze(vec3 dir) {
  vec3 haze;

  if (uDusk > 0.5) {
    haze = duskHaze(dir);
  } else {
    haze = wetHaze(dir);
  }

  return haze;
}

float layered(float origin, float rise, float range, float scale) {
  float climb = rise * range / scale;
  float thinning = abs(climb) < 0.001 ? 1.0 : (1.0 - exp(-climb)) / climb;

  return range * exp(-max(origin, 0.0) / scale) * min(thinning, 3.0);
}

float dryExtinction(vec3 origin, vec3 ray, float range) {
  return uFogDensity * (layered(origin.y, ray.y, range, 1500.0) + 0.9 * layered(origin.y, ray.y, range, 95.0));
}

float wetExtinction(vec3 origin, vec3 ray, float range) {
  float reach = min(range, 240.0);
  float banks = 0.0;
  float ceiling = 0.0;
#ifdef CHASE
  float lying = 0.0;
#endif

  for (int i = 0; i < 3; i++) {
    float t = i == 0 ? 0.2 : (i == 1 ? 0.5 : 0.86);
    vec3 p = origin + ray * reach * t;
    vec2 q = p.xz + vec2(p.y * 0.8, -p.y * 0.5) - uFogDrift * 0.75;
    float wide = textureLod(uNoise, q * 0.0048828125, 0.0).r;
    float fine = textureLod(uNoise, q * 0.0166015625 + 0.21, 1.0).g;
    banks += (wide * 0.72 + fine * 0.28) * (i == 1 ? 0.4 : 0.3);
    ceiling += smoothstep(3.0, 30.0, p.y - origin.y + 1.4) * (i == 1 ? 0.4 : 0.3);
#ifdef CHASE
    float rise = p.y - uLowland.x - dot(uLowland.yz, p.xz - cameraPosition.xz);
    lying += exp(-max(rise, 0.0) * 0.62) * smoothstep(0.4, 0.66, wide * 0.5 + fine * 0.5) * (i == 1 ? 0.4 : 0.3);
#endif
  }

  float varied = mix(0.42, 1.62, smoothstep(0.22, 0.8, banks));
  float opened = range - 7.0 * (1.0 - exp(-range / 14.0));

#ifdef CHASE
  return (uFogDensity * (mix(0.8, varied, 0.7) + ceiling * mix(1.0, 3.4, uStorm)) + uLowland.w * lying) * opened;
#else
  return uFogDensity * (varied + ceiling * mix(1.0, 3.4, uStorm)) * opened;
#endif
}

float stormExtinction(vec3 origin, vec3 ray, float range) {
  float depth;

  if (uDusk > 0.5) {
    depth = dryExtinction(origin, ray, range);
  } else {
    depth = wetExtinction(origin, ray, range);
  }

  return depth;
}

vec3 applyStorm(vec3 color, vec3 worldPosition) {
  vec3 ray = worldPosition - cameraPosition;
  float range = length(ray);
  ray /= max(range, 1e-4);
  float optical = stormExtinction(cameraPosition, ray, range);
  float transmittance = exp(-optical);

  float curtain = textureLod(uNoise, ray.xz * 0.62 + vec2(uFogDrift.x * 0.0014, ray.y * 0.5 + uTime * 0.02), 1.5).g;
  float veil = 1.0 + (curtain - 0.5) * 0.16 * uRain;

  return mix(stormHaze(ray) * veil, color, transmittance);
}
`;

let installed = false;

export const installAtmosphere = (): void => {
  if (installed) return;
  installed = true;

  ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
varying vec3 vStormPosition;
#endif
`;

  ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
vStormPosition = cameraPosition + mvPosition.xyz * mat3(viewMatrix);
#endif
`;

  ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
varying vec3 vStormPosition;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
#endif
`;

  ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
#if defined(CHASE) && defined(HUNTED)
float outlined = uBehind * max(tailStop() * 0.86 * (1.0 - smoothstep(22.0, 27.0, distance(vStormPosition, uTail.xyz))), 0.62 * (1.0 - smoothstep(8.0, 17.0, distance(vStormPosition, uTail.xyz))));
gl_FragColor.rgb = mix(applyStorm(gl_FragColor.rgb, vStormPosition), gl_FragColor.rgb, outlined);
#else
gl_FragColor.rgb = applyStorm(gl_FragColor.rgb, vStormPosition);
#endif
#endif
`;

  ShaderChunk.lights_pars_begin += /* glsl */ `
#if defined( CHASE ) && ! defined( USE_FOG )
${LAMPS}
#endif
#ifdef SUNLIT
#ifndef USE_FOG
uniform float uDusk;
uniform vec3 uSunDirection;
#endif
${SUN_PATH}
float gArrival = 1.0;

float sunArrival(vec3 p) {
  float open = 1.0;

  if (uDusk > 0.5) {
    open = smoothstep(-0.35, 0.6, hillGap(p));
    if (open > 0.01) open *= standShade(p);
  }

  return open;
}
#endif
`;

  ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `getDirectionalLightInfo( directionalLight, directLight );
#ifdef SUNLIT
gArrival = sunArrival( cameraPosition + geometryPosition * mat3( viewMatrix ) );
directLight.color *= gArrival;
#endif`,
  );

  ShaderChunk.lights_fragment_end += LAMP_SURFACE;

  ShaderChunk.lights_fragment_maps += /* glsl */ `
#if defined( SUNLIT ) && defined( USE_ENVMAP ) && defined( STANDARD )
if (gArrival < 1.0) {
  vec3 sunward = normalize((viewMatrix * vec4(uSunDirection, 0.0)).xyz);
  float facing = dot(geometryNormal, sunward) * 0.5 + 0.5;
  float glancing = max(dot(reflect(-geometryViewDir, geometryNormal), sunward), 0.0);
  float hidden = 1.0 - gArrival;
  irradiance *= mix(vec3(1.0), mix(vec3(0.92, 0.95, 0.99), vec3(0.4, 0.48, 0.62), facing * facing), hidden);
  radiance *= mix(vec3(1.0), vec3(0.24, 0.3, 0.42), hidden * glancing * glancing);
#ifdef USE_CLEARCOAT
  clearcoatRadiance *= mix(vec3(1.0), vec3(0.24, 0.3, 0.42), hidden * glancing * glancing);
#endif
}
#endif
`;
};

export const createStormFog = (): FogExp2 => {
  return new FogExp2(0x9fb0a8, 0.01);
};

type ShaderPatch = (shader: WebGLProgramParametersWithUniforms) => void;

export const useAtmosphere = <T extends Material>(material: T, patch?: ShaderPatch, key = 'storm'): T => {
  installAtmosphere();

  material.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, atmosphere);
    patch?.(shader);
  };
  material.customProgramCacheKey = (): string => key;
  underSky(material);

  return material;
};

export const useAtmosphereTree = (root: Object3D): void => {
  root.traverse((node) => {
    const material = (node as { material?: Material | Material[] }).material;

    if (!material) return;

    for (const entry of Array.isArray(material) ? material : [material]) {
      useAtmosphere(entry);
    }
  });
};

const STORM_SUN = new Vector3(-0.35, 0.42, -0.84).normalize();

const mixInto = (out: Vector3, a: readonly number[], b: readonly number[], t: number): Vector3 => {
  return out.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
};

const lift = (out: Vector3, target: readonly number[], t: number): Vector3 => {
  return out.set(lerp(out.x, target[0], t), lerp(out.y, target[1], t), lerp(out.z, target[2], t));
};

const clearNight = (): void => {
  atmosphere.uGloom.value = 0;
  atmosphere.uScud.value = 0;
  atmosphere.uFlash.value.w = 0;
};

export const updateAtmosphere = (weather: WeatherState, wind: Vector3, drift: Vector3): void => {
  const clear = weather.clearing;
  clearNight();

  atmosphere.uDusk.value = 0;
  atmosphere.uTime.value = weather.time;
  atmosphere.uFogDensity.value = weather.fogDensity;
  atmosphere.uFogDrift.value.set(drift.x, drift.z);
  atmosphere.uStorm.value = weather.storm;
  atmosphere.uRain.value = weather.rain;
  atmosphere.uFilm.value = weather.film;
  atmosphere.uGust.value = weather.gustLead;
  atmosphere.uCanopy.value = weather.canopy;
  atmosphere.uSunlit.value = 1;
  atmosphere.uSunDirection.value.copy(STORM_SUN);
  atmosphere.uWind.value.copy(wind);

  lift(mixInto(atmosphere.uHorizon.value, [0.54, 0.6, 0.55], [0.43, 0.5, 0.46], weather.storm), [0.86, 0.8, 0.68], clear * 0.85);
  lift(mixInto(atmosphere.uZenith.value, [0.36, 0.46, 0.47], [0.24, 0.32, 0.33], weather.storm), [0.42, 0.56, 0.68], clear * 0.8);
  mixInto(atmosphere.uSunColor.value, [0.14, 0.135, 0.12], [2.5, 1.95, 1.25], clear);
  lift(mixInto(atmosphere.uAmbientSky.value, [0.55, 0.58, 0.53], [0.41, 0.44, 0.41], weather.storm), [0.68, 0.7, 0.7], clear * 0.8);
  mixInto(atmosphere.uAmbientGround.value, [0.1, 0.1, 0.075], [0.16, 0.14, 0.1], clear);
  atmosphere.uGloom.value = weather.gloom;
};

export const duskAtmosphere = (weather: WeatherState, wind: Vector3, drift: Vector3, sun: Vector3): void => {
  atmosphere.uDusk.value = 1;
  atmosphere.uTime.value = weather.time;
  atmosphere.uFogDensity.value = weather.fogDensity;
  atmosphere.uFogDrift.value.set(drift.x, drift.z);
  atmosphere.uStorm.value = 0;
  atmosphere.uRain.value = 0;
  atmosphere.uFilm.value = 0;
  atmosphere.uGust.value = weather.gustLead;
  atmosphere.uCanopy.value = 0;
  atmosphere.uWind.value.copy(wind);
  atmosphere.uHorizon.value.set(0.41, 0.475, 0.585);
  atmosphere.uZenith.value.set(0.2, 0.32, 0.51);
  atmosphere.uSunColor.value.set(3.5, 1.98, 0.8);
  atmosphere.uSunDirection.value.copy(sun);
  atmosphere.uAmbientSky.value.set(0.335, 0.375, 0.448);
  atmosphere.uAmbientGround.value.set(0.124, 0.106, 0.085);
  clearNight();
};
