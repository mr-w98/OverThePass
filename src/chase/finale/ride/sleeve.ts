import { DataTexture, FloatType, Matrix4, type MeshPhysicalMaterial, NearestFilter, RedFormat, RepeatWrapping, type Texture, Vector4 } from 'three';

export const TOUCHES = 20;
export const EDGE = 256;

export interface LimbUniforms {
  uStill: { value: Matrix4 };
  uTorn: { value: Matrix4 };
  uTwist: { value: number };
  uClench: { value: number };
  uWrung: { value: number };
  uParted: { value: number };
  uBleed: { value: number };
  uClock: { value: number };
  uBare: { value: number };
  uEdge: { value: Texture };
  uTouchA: { value: Vector4[] };
  uTouchB: { value: Vector4[] };
  uTouchCount: { value: number };
}

export const jag = (angle: number, seed: number): number => {
  const wave = (rate: number, phase: number): number => Math.sin(angle * rate + phase + seed * 1.7);
  const saw = (rate: number, phase: number): number => {
    const x = ((angle / (Math.PI * 2)) * rate + phase + seed * 0.37) % 1;
    const y = (x + 1) % 1;

    return Math.abs(y - 0.5) * 2 - 0.5;
  };
  const seam = ((((angle - 1.1 - seed) / (Math.PI * 2)) % 1) + 1) % 1 - 0.5;
  const notch = Math.exp(-(seam * seam) / 0.0016);

  return wave(2, 0.4) * 0.0032 + wave(3, 2.1) * 0.0024 + saw(7, 0.1) * 0.0046 + saw(17, 0.6) * 0.0026 + saw(41, 0.3) * 0.0013 + wave(23, 1) * 0.0007 - notch * 0.012;
};

const edgeMap = (): Texture => {
  const data = new Float32Array(EDGE);

  for (let i = 0; i < EDGE; i++) {
    data[i] = jag((i / EDGE) * Math.PI * 2, 0);
  }

  const texture = new DataTexture(data, EDGE, 1, RedFormat, FloatType);
  texture.wrapS = RepeatWrapping;
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;

  return texture;
};

export const createLimbUniforms = (): LimbUniforms => ({
  uStill: { value: new Matrix4() },
  uTorn: { value: new Matrix4() },
  uTwist: { value: 0 },
  uClench: { value: 0 },
  uWrung: { value: 0 },
  uParted: { value: 0 },
  uBleed: { value: 0 },
  uClock: { value: 0 },
  uBare: { value: 0 },
  uEdge: { value: edgeMap() },
  uTouchA: { value: Array.from({ length: TOUCHES }, () => new Vector4()) },
  uTouchB: { value: Array.from({ length: TOUCHES }, () => new Vector4()) },
  uTouchCount: { value: 0 },
});

export const LIMB_NOISE = /* glsl */ `
float limbHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float limbNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(limbHash(i), limbHash(i + vec2(1.0, 0.0)), f.x), mix(limbHash(i + vec2(0.0, 1.0)), limbHash(i + vec2(1.0)), f.x), f.y);
}

float limbGrain(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 low = i.xy + i.z * vec2(37.0, 17.0);
  vec2 high = low + vec2(37.0, 17.0);
  float a = mix(mix(limbHash(low), limbHash(low + vec2(1.0, 0.0)), f.x), mix(limbHash(low + vec2(0.0, 1.0)), limbHash(low + 1.0), f.x), f.y);
  float b = mix(mix(limbHash(high), limbHash(high + vec2(1.0, 0.0)), f.x), mix(limbHash(high + vec2(0.0, 1.0)), limbHash(high + 1.0), f.x), f.y);
  return mix(a, b, f.z);
}
`;

export const LIMB_PLACE = /* glsl */ `
uniform mat4 uStill;
uniform mat4 uTorn;
uniform float uTwist;
uniform float uClench;
uniform float uWrung;
uniform float uParted;
uniform float uCut;
uniform float uBare;

float limbTurn(float along) {
  return uTwist * smoothstep(0.095, 0.186, along) * (1.0 - smoothstep(0.236, 0.31, along));
}

vec3 limbPlace(float along, float angle, float range, float lift, float belongs, out float folded) {
  float fist = uClench * smoothstep(0.156, 0.186, along) * (1.0 - smoothstep(0.250, 0.296, along));
  float wrung = uWrung * smoothstep(0.100, 0.130, along) * (1.0 - smoothstep(0.182, 0.214, along));
  float under = 0.5 - 0.5 * cos(angle - 0.25);
  float bulk = clamp((range - 0.046) / 0.036, 0.0, 1.0);
  float spare = mix(under, bulk, step(0.001, range));
  float wander = limbNoise(vec2(angle * 1.6 + 20.0, along * 46.0)) - 0.5;
  float ridge = sin(angle * 11.0 + wander * 5.0 + sin(angle * 3.0) * 1.3);
  float crest = 1.0 - pow(abs(sin(angle * 7.0 + wander * 4.0 + 1.0)), 0.55);
  float gaps = 0.5 + 0.5 * cos((along - 0.2245) * 6.2831853 / 0.0235);
  float held = 0.0415 + 0.0034 * gaps * (0.6 + 0.8 * spare) + spare * 0.0035 * ridge * gaps;
  held = mix(held, 0.0370 + 0.0016 * ridge, uBare * belongs);
  float knot = mix(0.0352, 0.0385, abs(sin(angle))) + (0.0026 + 0.0030 * spare) * crest + 0.0012 * ridge;
  float rolled = 0.5 + 0.5 * sin((along - 0.12) * 520.0 + angle * 2.0 + wander * 6.0);
  folded = max(fist * (1.0 - gaps) * 0.4, wrung * (1.0 - crest) * 0.75);
  range = max(range, 0.0);
  range = mix(range, held, fist);
  range = mix(range, knot + 0.0016 * rolled * wrung, wrung);
  float spill = uClench * (1.0 - uWrung * 0.4) * exp(-pow((along - 0.276) / 0.014, 2.0)) * 0.006;
  range += spill * (0.5 + 0.5 * ridge) + lift;
  float turned = angle + limbTurn(along);
  vec4 spot = vec4(along, cos(turned) * range, sin(turned) * range, 1.0);
  float own = mix(smoothstep(0.122, 0.186, along), belongs, uParted);

  return mix((uStill * spot).xyz, (uTorn * spot).xyz, own);
}
`;

const TOUCH = /* glsl */ `
uniform vec4 uTouchA[${TOUCHES}];
uniform vec4 uTouchB[${TOUCHES}];
uniform int uTouchCount;

float touchShade(vec3 spot, vec3 face) {
  float open = 1.0;

  for (int i = 0; i < ${TOUCHES}; i++) {
    if (i >= uTouchCount) break;

    vec3 from = uTouchA[i].xyz;
    vec3 span = uTouchB[i].xyz - from;
    float wide = uTouchA[i].w;
    vec3 toward = from + span * clamp(dot(spot - from, span) / max(dot(span, span), 1e-8), 0.0, 1.0) - spot;
    float away = max(length(toward), 1e-4);
    float seen = clamp(wide / away, 0.0, 1.0);
    open *= 1.0 - seen * seen * clamp(dot(face, toward / away) * 0.75 + 0.35, 0.0, 1.0) * 0.86;
  }

  return open;
}
`;

const VERTEX_PARS = /* glsl */ `
attribute float limb;
uniform mat4 uBack;
varying vec3 vLimb;
varying vec3 vPlace;
varying float vOwn;
varying float vFolded;
${LIMB_NOISE}
${LIMB_PLACE}

vec3 limbWarp(vec3 spot, out vec3 cloth, out float folded) {
  vec3 local = (uBack * vec4(spot, 1.0)).xyz;
  float range = length(local.yz);
  float angle = atan(local.z, local.y);
  cloth = vec3(local.x, local.yz / max(range, 1e-5));

  return limbPlace(local.x, angle, range, 0.0, LIMB_SIDE, folded);
}
`;

const VERTEX = /* glsl */ `
vOwn = limb;
vFolded = 0.0;
vLimb = vec3(0.0, 1.0, 0.0);
if (limb > 0.0) {
  vec3 cloth;
  vec3 unused;
  float folded;
  float spare;
  vec3 face = normalize(objectNormal);
  vec3 along = normalize(abs(face.y) < 0.9 ? cross(face, vec3(0.0, 1.0, 0.0)) : cross(face, vec3(1.0, 0.0, 0.0)));
  vec3 across = cross(face, along);
  vec3 moved = limbWarp(transformed, cloth, folded);
  vec3 aside = limbWarp(transformed + along * 0.0012, unused, spare) - moved;
  vec3 above = limbWarp(transformed + across * 0.0012, unused, spare) - moved;
  vec3 swept = cross(aside, above);
  float wide = length(swept);
  vec3 turned = wide > 1e-12 ? swept / wide : face;
  transformed = mix(transformed, moved, limb);
  vNormal = normalize(normalMatrix * normalize(mix(face, turned, limb)));
  vLimb = cloth;
  vFolded = folded * limb;
}
vPlace = transformed;
#include <project_vertex>
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uEdge;
uniform float uCut;
uniform float uParted;
uniform float uBleed;
varying vec3 vLimb;
varying vec3 vPlace;
varying float vOwn;
varying float vFolded;
${LIMB_NOISE}
${TOUCH}
float limbPast = -1.0;
float limbGore = 0.0;
`;

const CUT = /* glsl */ `
#include <clipping_planes_fragment>
if (vOwn > 0.5) {
  float round = atan(vLimb.z, vLimb.y) / 6.2831853;
  limbPast = (vLimb.x - uCut - textureLod(uEdge, vec2(round, 0.5), 0.0).r) * LIMB_WAY;
  if (limbPast > 0.0) discard;
}
`;

const GORE = /* glsl */ `
if (uBleed > 0.0 && vOwn > 0.01) {
  float inside = max(-limbPast, 0.0);
  float seep = limbGrain(vPlace * 90.0) * 0.5 + limbGrain(vPlace * 260.0) * 0.32 + limbGrain(vPlace * 700.0) * 0.18;
  float reach = uBleed * LIMB_SOAK;
  limbGore = smoothstep(0.0, 0.05, reach * (1.0 - inside / LIMB_REACH) - seep * 0.8 + 0.16) * step(inside, LIMB_REACH);
  float fibre = 1.0 - smoothstep(0.0012, 0.0034, inside + (limbGrain(vPlace * 900.0) - 0.5) * 0.002);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.080, 0.064) * (0.5 + limbGrain(vPlace * 1900.0)), fibre * uParted * 0.85);
  roughnessFactor = mix(roughnessFactor, 0.85, fibre * uParted);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.115, 0.004, 0.004), vec3(0.028, 0.0012, 0.0015), clamp(limbGore * 1.4 - seep * 0.5, 0.0, 1.0)), limbGore * 0.92);
  roughnessFactor = mix(roughnessFactor, 0.16, limbGore * 0.85);
}
#include <lights_physical_fragment>
material.clearcoat = max(material.clearcoat, limbGore * 0.9);
`;

const SHADE = /* glsl */ `
outgoingLight *= mix(1.0, touchShade(vPlace, normalize(cross(dFdx(vPlace), dFdy(vPlace))) * (gl_FrontFacing ? 1.0 : -1.0)), 0.88) * (1.0 - 0.72 * vFolded);
if (!gl_FrontFacing) outgoingLight *= 0.35;
#include <opaque_fragment>
`;

export interface SleeveOwn {
  uBack: { value: Matrix4 };
  uCut: { value: number };
}

export const dressSleeve = (torn: boolean, shared: LimbUniforms, own: SleeveOwn) => {
  return (material: MeshPhysicalMaterial): void => {
    const { onBeforeCompile } = material;
    const key = material.customProgramCacheKey();
    const name = torn ? 'torn' : 'still';
    material.defines = { ...material.defines, CHASE: 1, LIMB_SIDE: torn ? '1.0' : '0.0', LIMB_WAY: torn ? '-1.0' : '1.0', LIMB_SOAK: torn ? '1.0' : '1.0', LIMB_REACH: torn ? '0.085' : '0.075' };

    material.onBeforeCompile = (shader, renderer): void => {
      onBeforeCompile.call(material, shader, renderer);
      Object.assign(shader.uniforms, shared, own);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_PARS}`).replace('#include <project_vertex>', VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
        .replace('#include <clipping_planes_fragment>', CUT)
        .replace('#include <lights_physical_fragment>', GORE)
        .replace('#include <opaque_fragment>', SHADE);
    };
    material.customProgramCacheKey = (): string => `ride-${name}-${key}`;
  };
};
