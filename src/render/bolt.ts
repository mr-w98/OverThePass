import { Matrix4, type Texture, Vector3, Vector4 } from 'three';

export interface Bolt {
  serial: number;
  flash: number;
  cast: number;
  veil: number;
  alone: boolean;
  blind: number;
  sheet: number;
  hold: number;
  gentle: boolean;
  near: number;
  pan: number;
  readonly aim: Vector3;
  readonly from: Vector3;
  readonly hand: Vector3;
  readonly crown: Vector3;
}

export const bolt: Bolt = {
  serial: 0,
  flash: 0,
  cast: 0,
  veil: 0,
  alone: false,
  blind: 0,
  sheet: 0,
  hold: 0,
  gentle: false,
  near: 0,
  pan: 0,
  aim: new Vector3(0, 0.3, 1),
  from: new Vector3(),
  hand: new Vector3(),
  crown: new Vector3(),
};

export const boltUniforms = {
  uBolt: { value: new Vector4() },
  uBoltReach: { value: new Vector4(1, 1, 0, 0) },
  uBoltMatrix: { value: new Matrix4() },
  uBoltMap: { value: null as Texture | null },
};

export const quench = (): void => {
  bolt.flash = 0;
  bolt.cast = 0;
  bolt.veil = 0;
  boltUniforms.uBolt.value.w = 0;
};

export const BOLT = /* glsl */ `
uniform vec4 uBolt;
uniform vec4 uBoltReach;
uniform mat4 uBoltMatrix;
uniform sampler2D uBoltMap;

const vec3 BOLT_TINT = vec3(0.79, 0.9, 1.1);

float boltOpen(vec3 p) {
#ifdef HUNTED
  return 1.0;
#else
  vec4 spot = uBoltMatrix * vec4(p, 1.0);
  if (uBoltReach.z <= 0.0 || spot.w <= 0.5 || spot.w > 44.0) return 1.0;

  vec2 place = spot.xy / spot.w * 0.5 + 0.5;
  if (any(lessThan(place, vec2(0.0))) || any(greaterThan(place, vec2(1.0)))) return 1.0;

  float haze = clamp((spot.w / uBoltReach.x - 1.0) * 0.5, 0.0, 3.0);
  vec2 thrown = textureLod(uBoltMap, place, haze).rg;
  float shade = thrown.r * smoothstep(uBoltReach.x, uBoltReach.x + 0.7, spot.w);
#ifdef USE_FOG
  shade = max(shade, 0.5 * thrown.g * smoothstep(uBoltReach.y, uBoltReach.y + 0.7, spot.w));
#elif !defined(STANDARD)
  shade = max(shade, 0.58 * thrown.g * smoothstep(uBoltReach.y, uBoltReach.y + 0.7, spot.w));
#endif

  return 1.0 - shade * uBoltReach.z * smoothstep(44.0, 30.0, spot.w);
#endif
}

vec3 boltSky(float up, float belly) {
  return BOLT_TINT * (uBolt.w * (0.0065 + 0.0095 * belly * smoothstep(0.02, 0.24, up)));
}

float boltShade(vec3 p) {
  return uBolt.w > 0.0 ? mix(1.0, boltOpen(p), uBoltReach.w) : 1.0;
}

vec3 boltLight(vec3 n, vec3 p, float open) {
  vec3 gap = uBolt.xyz - p;
  float reach = dot(gap, gap);
  float faced = dot(n, gap * inversesqrt(max(reach, 1e-3)));

#ifdef HUNTED
  return BOLT_TINT * (uBolt.w * 0.15 * max(faced * 1.12 - 0.12, 0.0));
#else
  return BOLT_TINT * (uBolt.w * open * max(faced * 0.72 + 0.28, 0.0) / (1.0 + reach * 0.0011));
#endif
}
`;
