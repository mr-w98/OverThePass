import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS } from '../../render/atmosphere';
import { HASHES } from './wetGlsl';

export const FLARE_VERTEX = /* glsl */ `
in vec4 aSpot;
in vec4 aShine;
out vec2 vQuad;
out vec3 vTint;
out float vHaze;
out float vCore;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vec3 center = aSpot.xyz;
  vec3 ray = center - cameraPosition;
  float range = length(ray);
  float optical = stormExtinction(cameraPosition, ray / range, range);
  vHaze = clamp(optical * 0.5, 0.0, 1.0);
  vCore = aShine.w;
  vTint = aShine.rgb * exp(-optical * 0.72);
  float size = max(aSpot.w * (0.5 + vHaze * 1.9), range * 0.012);
  vec4 view = viewMatrix * vec4(center, 1.0);
  view.xy += position.xy * size;
  view.z += min(0.3, range * 0.1);
  vQuad = position.xy;
  gl_Position = dot(vTint, vec3(1.0)) < 0.0004 ? vec4(0.0, 0.0, -3.0, 1.0) : projectionMatrix * view;
}
`;

export const FLARE_FRAGMENT = /* glsl */ `
in vec2 vQuad;
in vec3 vTint;
in float vHaze;
in float vCore;
out vec4 outColor;

void main() {
  float r = length(vQuad);
  float edge = clamp(1.0 - r, 0.0, 1.0);
  float halo = edge * edge * (0.05 + 0.17 / (1.0 + r * r * 28.0)) * (0.5 + vHaze * 1.9);
  float core = exp(-r * r * 130.0) * vCore * 1.7;
  outColor = vec4(mix(vTint, vec3(dot(vTint, vec3(0.4))), core * 0.16) * (halo + core), 0.0);
}
`;

export const STREAK_VERTEX = /* glsl */ `
in vec4 aPlace;
out vec3 vWorld;
out vec3 vSurface;
out vec4 vPlace;

void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vSurface = normal;
  vPlace = aPlace;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const STREAK_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vSurface;
in vec4 vPlace;
out vec4 outColor;
uniform vec4 uLights[2];
uniform vec3 uLightTint;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${HASHES}

void main() {
  vec3 view = cameraPosition - vWorld;
  float range = length(view);
  view /= range;
  vec3 up = normalize(vSurface);
  vec2 plane = vPlace.xy;
  vec4 broad = textureLod(uNoise, plane * vec2(0.071, 0.021) + 0.19, 0.0);
  vec4 middle = texture(uNoise, plane * vec2(0.33, 0.083) + 0.4);
  vec4 fine = texture(uNoise, plane * vec2(1.3, 0.41));
  float wet = smoothstep(0.36, 0.66, broad.g * 0.5 + middle.r * 0.5) * 0.85 + 0.15;
  wet *= mix(0.45, 1.0, smoothstep(0.32, 0.6, middle.b * 0.6 + fine.g * 0.4));
  vec2 tilt = ((fine.gb - 0.5) * 0.06 + (middle.gb - 0.5) * 0.045) * exp(-range * 0.02);
  vec3 normal = normalize(up + vec3(tilt.x, 0.0, tilt.y));
  float grain = mix(0.15, 0.075, wet);
  float sum = 0.0;

  for (int i = 0; i < 2; i++) {
    vec3 toward = uLights[i].xyz - vWorld;
    float reach = length(toward);
    vec3 way = toward / reach;
    vec3 halfway = normalize(way + view);
    float rise = max(dot(halfway, normal), 0.05);
    float spread = sqrt(max(1.0 - rise * rise, 0.0)) / rise;
    float lobe = exp(-spread * spread / (grain * grain));
    float glancing = 0.04 + 0.96 * pow(1.0 - max(dot(view, halfway), 0.0), 5.0);
    sum += uLights[i].w * lobe * glancing / (0.35 + reach * 0.055) * smoothstep(0.0, 0.05, way.y + 0.02);
  }

  float optical = stormExtinction(cameraPosition, -view, range);
  outColor = vec4(uLightTint * sum * wet * uFilm * 2.6 * exp(-optical * 0.5), 0.0);
}
`;

export const LITTER_VERTEX = /* glsl */ `
in vec4 aSpot;
in vec4 aTurn;
in vec3 aTint;
out vec3 vWorld;
out vec3 vSurface;
out vec3 vTint;
out vec2 vLeaf;

void main() {
  float c = cos(aTurn.x);
  float s = sin(aTurn.x);
  vec3 local = position * aSpot.w;
  local.y *= aTurn.y;
  local = vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);
  local.y += dot(local.xz, aTurn.zw);
  vWorld = (modelMatrix * vec4(aSpot.xyz + local, 1.0)).xyz;
  vSurface = normalize(vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c) - vec3(aTurn.z, 0.0, aTurn.w));
  vTint = aTint;
  vLeaf = position.xz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const LITTER_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vSurface;
in vec3 vTint;
in vec2 vLeaf;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 normal = normalize(vSurface) * (gl_FrontFacing ? 1.0 : -1.0);
  float vein = 1.0 - smoothstep(0.02, 0.06, abs(vLeaf.x));
  vec3 albedo = vTint * (1.0 - vein * 0.3) * mix(1.0, 0.62, uFilm) * mix(0.8, 1.15, texture(uNoise, vWorld.xz * 3.0).g);
  vec3 color = albedo * (uAmbientSky + uSunColor * max(dot(normal, uSunDirection), 0.0) * 0.3) * (1.0 - 0.42 * uCanopy);
  float fresnel = 0.03 + 0.6 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
  color += stormHaze(normalize(reflect(-view, normal) + vec3(0.0, 0.1, 0.0))) * fresnel * uFilm * 0.6;
#ifdef CHASE
  color += albedo * lampLight(normal, vWorld) + lampShine(normal, view, 0.72, vWorld) * 0.24;
#endif

  outColor = vec4(applyStorm(color, vWorld), 1.0);
}
`;

export const SPATTER_VERTEX = /* glsl */ `
in vec4 aSeed;
in float aBurst;
out vec2 vQuad;
out vec3 vWorld;
out float vFade;
uniform vec4 uBursts[BURSTS];
uniform vec2 uAges[BURSTS];
${ATMOSPHERE_PARS}

void main() {
  int burst = int(aBurst + 0.5);
  vec4 source = uBursts[burst];
  float age = uAges[burst].x - aSeed.w * 0.05;
  float force = uAges[burst].y;
  float turn = aSeed.x * 6.2831853;
  float lift = mix(0.9, 3.4, aSeed.y * aSeed.y) * mix(0.45, 1.15, force);
  float spread = mix(0.5, 2.6, aSeed.z) * mix(0.5, 1.2, force);
  float life = lift * 2.0 / 9.81 + 0.05;
  float shown = step(0.0, age) * step(age, life) * step(0.001, source.w);
  vec3 start = source.xyz + vec3(cos(turn), 0.0, sin(turn)) * source.w * 0.5 * aSeed.z;
  vec3 speed = vec3(cos(turn) * spread, lift, sin(turn) * spread);
  vec3 center = start + speed * age - vec3(0.0, 4.905 * age * age, 0.0) + uWind * 0.02 * age;
  vec3 going = speed - vec3(0.0, 9.81 * age, 0.0);
  vec3 toward = normalize(cameraPosition - center);
  vec3 side = normalize(cross(going, toward));
  float range = length(cameraPosition - center);
  float width = max(mix(0.0025, 0.0085, fract(aSeed.w * 7.3)) * mix(0.8, 1.3, force), range * 0.00105);
  float stretch = width + length(going) * 0.011;
  vWorld = center + side * position.x * width + normalize(going) * position.y * stretch;
  vQuad = position.xy;
  vFade = shown * (1.0 - smoothstep(life * 0.7, life, age));
  gl_Position = shown < 0.5 ? vec4(0.0, 0.0, -3.0, 1.0) : projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const SPATTER_FRAGMENT = /* glsl */ `
in vec2 vQuad;
in vec3 vWorld;
in float vFade;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  float body = smoothstep(1.0, 0.25, length(vQuad));
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 light = stormHaze(-view) * 0.9 + uAmbientSky * 0.12;
#ifdef CHASE
  light += lampLight(view, vWorld) * 0.34;
#endif
  outColor = vec4(applyStorm(light, vWorld), body * vFade * 0.6);
}
`;
