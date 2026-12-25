import { type DataArrayTexture, DoubleSide, GLSL3, ShaderMaterial, type Texture, type Vector2, Vector3, type Vector4 } from 'three';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, DITHER, atmosphere, frameIndex, SkyMaterial } from '../../render/atmosphere';
import { COVER, coverUniforms } from '../terrain/CoverMap';
import { LAND_LIGHT, SUN_REACH, VEIL, grid } from '../terrain/landLight';
import { IMPOSTOR_COLUMNS, IMPOSTOR_COUNT, IMPOSTOR_ROWS, IMPOSTOR_VIEWS, Plant } from './species';

const TURN = (Math.PI * 2) / 1024;
export const MIRROR_BLEND = 10;
const wave = (frequency: number): string => (Math.round(frequency / TURN) * TURN).toFixed(10);

export const WIND = /* glsl */ `
uniform float uViewHeight;

vec2 stormSway(vec2 root, float phase, float quick) {
  float speed = length(uWind.xz);
  vec2 heading = uWind.xz / max(speed, 0.01);
  float wave = textureLod(uNoise, (root - uFogDrift) * ${grid(0.021)}, 0.0).r;
  float ripple = textureLod(uNoise, (root - uFogDrift * 0.75) * ${grid(0.042)} + 0.4, 0.0).g;
  float force = speed * 0.072 * (0.3 + 1.15 * wave + mix(0.12, 0.5, quick) * ripple + mix(0.19, 0.0, quick)) * (0.72 + 0.85 * uGust);
  float idle = sin(uTime * 1.35 + phase * 6.283 + root.x * ${wave(0.21)}) * 0.16 + sin(uTime * 2.9 + phase * 17.0) * 0.06;

  return heading * force * (1.0 + idle) + vec2(-heading.y, heading.x) * force * idle * 0.7;
}

float swayRate(float quick) {
  return 0.25 + length(uWind.xz) * mix(0.045, 0.11, quick);
}

float calmness(float speed, float range) {
  float pixels = speed / 60.0 * uViewHeight * 0.5 * projectionMatrix[1][1] / max(range, 0.3);

  return 1.0 - clamp(pixels * 0.5, 0.0, 1.0);
}
`;

export const COVERAGE = /* glsl */ `
void settle(float alpha) {
  if (alpha < 0.5) discard;
}
`;

export const FEATHER = /* glsl */ `
uniform float uSoft;

float feather(float amount) {
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.yx + 7.238 * mod(uFrame, 32.0), vec2(0.06711056, 0.00583715))));

  return mix(0.5, mix(0.12, 0.88, grain), amount * uSoft);
}
`;

const PLANT_VERTEX = /* glsl */ `
in vec4 aData;
in vec3 aPivot;
in vec4 iPlace;
in vec4 iShape;
in vec4 iFade;
out vec2 vUv;
out vec3 vNormal;
out vec3 vPlace;
out vec3 vTint;
out vec4 vVeil;
out vec4 vParts;
out float vCalm;
flat out float vShown;
uniform vec3 uTintLow;
uniform vec3 uTintHigh;
uniform float uSupple;
uniform float uLying;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${VEIL}
${WIND}
${COVER}

float settleOn(vec3 local, mat3 turn, float range) {
  float trust = 1.0 - smoothstep(52.0, 78.0, range);
  if (trust <= 0.0) return 0.0;

  if (uLying > 0.0) {
    vec2 half2 = (turn * vec3(uLying * iShape.x, 0.0, 0.0)).xz;
    float one = coverAt(iPlace.xz + half2).r;
    float two = coverAt(iPlace.xz - half2).r;
    float along = dot(local.xz, half2) / dot(half2, half2) * 0.5 + 0.5;
    float lift = max(0.0, coverAt(iPlace.xz).r - (one + two) * 0.5);

    return (mix(two, one, along) + lift - iPlace.y - 0.05) * trust;
  }

  float low = 1.0 - smoothstep(0.3, 1.5, local.y);
  if (low <= 0.0) return 0.0;

  return clamp(coverAt(iPlace.xz + local.xz).r - iPlace.y - 0.08, -1.6, 1.6) * low * trust;
}

void main() {
  float c = cos(iPlace.w);
  float s = sin(iPlace.w);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  float range = distance(iPlace.xyz + vec3(0.0, 1.2, 0.0), cameraPosition);
  float leaf = aData.a;
  float face = distance(iPlace.xyz + turn * aPivot * iShape.x, cameraPosition);
  float grow = mix(1.0, iFade.y * smoothstep(0.4, 1.35, face), leaf);
  vec3 local = turn * (aPivot + (position - aPivot) * grow) * iShape.x;
  vShown = normal.w < iFade.z ? iFade.x : iFade.w;
  if (leaf < 0.5) local.y += settleOn(local, turn, range);

  float seed = iShape.w;
  vec2 sway = stormSway(iPlace.xz, seed, 0.0);
  float rise = max(local.y, 0.0);
  float flex = aData.g;
  local.xz += iShape.yz * rise;
  float give = uSupple * (rise * 0.018 * min(rise * 0.12, 1.2) + flex * flex * 0.34);
  local.xz += sway * give;
  local.y -= dot(sway, sway) * uSupple * flex * 0.05;
  float beat = 3.4 + aData.b * 3.0;
  float flutter = min(length(sway), 1.2) * flex * leaf * uSupple * (1.0 - smoothstep(9.0, 25.0, range));
  local += vec3(0.022, 0.03, -0.022) * flutter * sin(uTime * beat + aData.b * 41.0 + position.x * 3.1);
  vCalm = calmness(length(sway) * give * swayRate(0.0) + flutter * beat * 0.031, range);

  vPlace = iPlace.xyz + local;
  vNormal = turn * normal.xyz;
  vUv = uv;
  vParts = vec4(aData.r, leaf, range, max(position.y, 0.0) * iShape.x);
  vTint = mix(uTintLow, uTintHigh, seed) * mix(0.8, 1.16, fract(seed * 7.31)) * mix(0.9, 1.1, aData.b);
  vVeil = stormVeil(vPlace);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
}
`;

const PLANT_FRAGMENT = /* glsl */ `
in vec2 vUv;
in vec3 vNormal;
in vec3 vPlace;
in vec3 vTint;
in vec4 vVeil;
in vec4 vParts;
in float vCalm;
flat in float vShown;
out vec4 outColor;
uniform sampler2D uSpray;
uniform sampler2D uSprayData;
uniform sampler2D uBark;
uniform sampler2D uBarkNormal;
uniform float uMossy;
${ATMOSPHERE_PARS}
${LAND_LIGHT}
${DITHER}
${FEATHER}

void main() {
  if (dissolved(vShown)) discard;

#ifdef CHASE
  gPlace = vPlace;
#endif
  gSunlit = sunReach(vPlace);
  vec3 view = normalize(cameraPosition - vPlace);
  vec3 normal = normalize(vNormal);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), view));
  vec3 above = cross(view, side);
  vec3 color;
  float occlusion = vParts.x;
  float near = 1.0 - smoothstep(14.0, 46.0, vParts.z);
  float sunlit = smoothstep(0.25, 0.85, occlusion);

  if (vParts.y > 0.5) {
    vec4 spray = texture(uSpray, vUv, -0.7);
    vec3 plane = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
    float clear = smoothstep(0.16, 0.7, distance(vPlace, cameraPosition));
    if (spray.a * clear * mix(1.0, smoothstep(0.06, 0.36, abs(dot(plane, view))), near) < feather(smoothstep(16.0, 44.0, vParts.z))) discard;
    vec2 tilt = texture(uSprayData, vUv, -0.7).gb * 2.0 - 1.0;
    normal = normalize(normal + (side * tilt.x + above * tilt.y) * mix(0.35, 0.95, near));
    vec3 around = texture(uSpray, vUv, 4.5).rgb;
    float relief = dot(spray.rgb, vec3(0.3, 0.6, 0.1)) / max(dot(around, vec3(0.3, 0.6, 0.1)), 0.004);
    vec3 albedo = spray.rgb * vTint * mix(1.0, 0.72, uFilm) * mix(1.0, clamp(relief, 0.35, 1.8), mix(0.35, 0.85, near));
    vec3 light = landLight(normal, sunlit) * occlusion;
    float woody = step(vUv.x, 0.25) * step(vUv.y, 0.25);
    vec3 glow = leafGlow(normal, view, sunlit) * vec3(1.0, 0.94, 0.5) * mix(0.35, 1.0, occlusion) * mix(1.0, 0.08, woody);
    color = albedo * (light + glow);
    float facing = abs(dot(normal, view));
    float skyward = smoothstep(-0.25, 0.7, reflect(-view, normal).y);
    color += uAmbientSky * skyward * (0.012 + 0.2 * pow(1.0 - facing, 5.0)) * 0.3 * uFilm * occlusion * near;
  } else {
    vec3 bark = texture(uBark, vUv).rgb;
    vec2 tilt = texture(uBarkNormal, vUv).rg * 2.0 - 1.0;
    normal = normalize(normal + (side * tilt.x + above * tilt.y) * mix(0.25, 1.0, near));
    float patches = textureLod(uNoise, vPlace.xz * 0.5 + vPlace.y * 0.13, 0.0).g;
    float moss = smoothstep(0.42, 0.72, patches + normal.y * 0.22 + (uMossy - 0.5) * 0.4) * max(uMossy, 1.0 - smoothstep(0.3, 3.4, vParts.w));
    float streak = smoothstep(0.35, 0.75, textureLod(uNoise, vec2(vUv.x * 0.7, vUv.y * 0.05 + 0.3), 0.0).g);
    vec3 albedo = bark * mix(0.62, 0.3, uFilm * mix(0.6, 1.0, streak));
    float tuft = textureLod(uNoise, vPlace.xz * 1.75 + vec2(vPlace.y * 1.1, vPlace.y * 0.6), 0.0).b * 0.65 + bark.g * 1.6;
    moss *= mix(1.0, smoothstep(0.2, 0.62, tuft + (moss - 0.5) * 0.5), near);
    normal = normalize(normal + (side * (tuft - 0.5) + above * (textureLod(uNoise, vPlace.zx * 1.75 - vPlace.y * 0.9, 0.0).b - 0.5)) * moss * near * 0.9);
    albedo = mix(albedo, vec3(0.05, 0.066, 0.018) * mix(0.7, 1.3, patches) * mix(1.0, mix(0.35, 1.7, smoothstep(0.2, 0.8, tuft)), near), moss * 0.8);
    color = albedo * landLight(normal, sunlit) * occlusion;
    vec3 mirrored = reflect(-view, normal);
    float fresnel = 0.03 + 0.5 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
    color += mix(uAmbientGround, uHorizon, smoothstep(-0.3, 0.5, mirrored.y)) * fresnel * uFilm * mix(0.35, 0.75, streak) * (1.0 - moss * 0.8) * occlusion * mix(0.5, 1.0, near);
  }

  outColor = vec4(mix(vVeil.rgb, color, vVeil.a), vCalm);
}
`;

const IMPOSTOR_VERTEX = /* glsl */ `
in float iKind;
in vec4 iPlace;
in vec4 iShape;
in float iShown;
flat out float vShown;
flat out float vLeafy;
out float vSunlit;
out vec4 vUv;
out vec3 vTint;
out vec4 vVeil;
out vec3 vSide;
out vec3 vToward;
out vec4 vParts;
out vec4 vPlace;
uniform vec2 uSizes[KINDS];
uniform vec3 uTintsLow[KINDS];
uniform vec3 uTintsHigh[KINDS];
uniform vec4 uFade;
uniform float uBorn;
uniform float uMirror;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${SUN_REACH}
${VEIL}
${WIND}

float mirrored(float range) {
  float left = 1.0 - smoothstep(uMirror, uMirror + ${MIRROR_BLEND.toFixed(1)}, range);

  return left <= 0.0 ? 1.0 : (left >= 1.0 ? 0.0 : -left);
}

vec2 cellAt(float cell, vec2 inner) {
  float column = mod(cell, COLUMNS);
  float row = floor(cell / COLUMNS);

  return vec2((column + mix(0.012, 0.988, inner.x)) / COLUMNS, 1.0 - (row + 1.0 - mix(0.006, 0.994, inner.y)) / ROWS);
}

void main() {
  int kind = int(iKind + 0.5);
  vec2 size = uSizes[kind];
  vec3 root = (modelMatrix * vec4(iPlace.xyz, 1.0)).xyz;
  vec3 toward = cameraPosition - root;
  toward.y = 0.0;
  float range = length(toward);
  toward /= max(range, 0.01);
  float shown = uMirror > 0.0 ? mirrored(range) : iShown;
  float ending = 1.0 - smoothstep(uFade.z * 0.88, uFade.z, range);
  float arrived = min(uMirror > 0.0 ? 1.0 : uBorn, ending);
  if (arrived < 1.0) shown = shown >= 1.0 ? arrived : (shown > 0.0 ? min(shown, arrived) : shown);

  if (shown == 0.0 || shown <= -1.0 || range > uFade.z) {
    vShown = 0.0;
    vLeafy = 0.0;
    vSunlit = 0.0;
    gl_Position = vec4(0.0, 0.0, -3.0, 1.0);
    vUv = vec4(0.0);
    vTint = vec3(0.0);
    vVeil = vec4(0.0);
    vSide = vec3(0.0);
    vToward = vec3(0.0);
    vParts = vec4(0.0);
    vPlace = vec4(0.0);
    return;
  }

  vec3 side = vec3(toward.z, 0.0, -toward.x);
  float angle = (iPlace.w - atan(toward.x, toward.z)) * VIEWS / 6.2831853;
  float first = floor(angle);
  vec2 inner = vec2(position.x * 0.5 + 0.5, position.y);
  vUv = vec4(cellAt(float(kind) * VIEWS + mod(first, VIEWS), inner), cellAt(float(kind) * VIEWS + mod(first + 1.0, VIEWS), inner));

  vShown = shown;
  vLeafy = kind == SNAG ? 0.08 : 1.0;
  vec3 local = side * position.x * size.x * iShape.x + vec3(0.0, position.y * size.y * iShape.x, 0.0);
  vec2 sway = stormSway(root.xz, iShape.w, 0.0);
  local.xz += sway * position.y * position.y * 0.2 * (1.0 - smoothstep(60.0, 240.0, range));

  vec3 place = root + local;
  float seed = iShape.w;
  vTint = mix(uTintsLow[kind], uTintsHigh[kind], seed) * mix(0.8, 1.16, fract(seed * 7.31));
  vVeil = stormVeil(place);
  vSide = side;
  vToward = toward;
  vSunlit = ridgeReach(root + vec3(0.0, size.y * iShape.x * 0.55, 0.0));
  vParts = vec4(position.x, position.y, smoothstep(0.32, 0.68, angle - first), range);
  vPlace = vec4(place, size.x * iShape.x);
  vec4 clip = viewMatrix * vec4(place, 1.0);
  clip.z += size.x * iShape.x * 0.45;
  vec4 front = projectionMatrix * clip;
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
  gl_Position.z = front.z / front.w * gl_Position.w;
}
`;

const IMPOSTOR_FRAGMENT = /* glsl */ `
const float LIT = 0.8;
const float GLOW = 1.25;
const float BULGE = 0.45;
const float SELF_SHADE = 0.5;
in vec4 vUv;
in vec3 vTint;
in vec4 vVeil;
in vec3 vSide;
in vec3 vToward;
in vec4 vParts;
in vec4 vPlace;
flat in float vShown;
flat in float vLeafy;
in float vSunlit;
out vec4 outColor;
uniform sampler2D uAtlas;
uniform sampler2D uAtlasData;
${ATMOSPHERE_PARS}
#ifdef CHASE
${ATMOSPHERE_FUNCTIONS}
#endif
${LAND_LIGHT}
${DITHER}
${FEATHER}

float crownReach(float tone) {
  if (uSunReady < 0.5 || vSunlit < 0.01) return vSunlit;

  float around = dot(textureLod(uAtlas, vUv.xy, 4.5).rgb, vec3(0.3, 0.6, 0.1));
  float raised = smoothstep(0.62, 1.4, tone / max(around, 0.004));
  float open = SELF_SHADE * mix(0.5, 1.5, raised);
  float far = smoothstep(64.0, 96.0, vParts.w);

  if (far < 1.0) {
    float crown = BULGE * vPlace.w * sqrt(max(0.0, 1.0 - vParts.x * vParts.x));
    vec3 surface = vPlace.xyz + vToward * crown * 0.8 - uSunDirection * (0.1 + (1.0 - raised) * (crown * 1.6 + 0.4));
    open = mix(mix(0.1, 1.0, propShade(surface)), open, far);
  }

  return vSunlit * open;
}

void main() {
  if (dissolved(vShown)) discard;

  vec4 one = texture(uAtlas, vUv.xy, -0.5);
  vec4 two = texture(uAtlas, vUv.zw, -0.5);
  float blend = vParts.z;
  float alpha = mix(one.a, two.a, blend);
  if (alpha < feather(1.0)) discard;

#ifdef CHASE
  gPlace = vPlace.xyz;
#endif
  gSunlit = crownReach(dot(mix(one.rgb, two.rgb, blend), vec3(0.3, 0.6, 0.1)));

  float share = blend * two.a / max(mix(one.a, two.a, blend), 0.01);
  vec3 data = mix(texture(uAtlasData, vUv.xy).rgb, texture(uAtlasData, vUv.zw).rgb, share);
  vec2 tilt = data.gb * 2.0 - 1.0;
  vec3 normal = normalize(vSide * tilt.x + vec3(0.0, tilt.y, 0.0) + vToward * sqrt(max(0.05, 1.0 - dot(tilt, tilt))));
  vec3 albedo = mix(one.rgb, two.rgb, share) * vTint * mix(1.0, 0.72, uFilm);
  vec3 color = albedo * (landLight(normal, LIT) + leafGlow(normal, vToward, LIT) * vec3(1.0, 0.94, 0.5) * GLOW * vLeafy);

#ifdef CHASE
  outColor = vec4(mix(stormHaze(normalize(vPlace.xyz - cameraPosition)), color, vVeil.a), 1.0);
#else
  outColor = vec4(mix(vVeil.rgb, color, vVeil.a), 1.0);
#endif
}
`;

const ROCK_VERTEX = /* glsl */ `
in float aLayer;
in vec4 iPlace;
in vec4 iShape;
in vec2 iFade;
out vec2 vUv;
out vec3 vNormal;
out vec3 vPlace;
out vec3 vLocal;
out vec3 vTint;
flat out float vLayer;
flat out float vShown;

void main() {
  float c = cos(iPlace.w);
  float s = sin(iPlace.w);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vec3 local = turn * (position * iShape.x);
  local.y += dot(local.xz, iShape.yz);
  vShown = iFade.x;
  vPlace = iPlace.xyz + local;
  vNormal = normalize(turn * normal - vec3(iShape.y, 0.0, iShape.z) * 0.5);
  vLocal = position * iShape.x;
  vUv = uv;
  vLayer = aLayer;
  vTint = mix(vec3(0.78, 0.86, 0.84), vec3(1.2, 1.1, 1.0), iShape.w) * (aLayer > 1.5 ? vec3(0.66, 0.7, 0.7) : vec3(1.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
}
`;

const ROCK_FRAGMENT = /* glsl */ `
precision highp sampler2DArray;
in vec2 vUv;
in vec3 vNormal;
in vec3 vPlace;
in vec3 vLocal;
in vec3 vTint;
flat in float vLayer;
flat in float vShown;
out vec4 outColor;
uniform sampler2DArray uRockColor;
uniform sampler2DArray uRockNormal;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${DITHER}

void main() {
  if (dissolved(vShown)) discard;

#ifdef CHASE
  gPlace = vPlace;
#endif
  gSunlit = sunReach(vPlace);
  vec3 normal = normalize(vNormal);
  vec3 dx = dFdx(vPlace);
  vec3 dy = dFdy(vPlace);
  vec2 ux = dFdx(vUv);
  vec2 uy = dFdy(vUv);
  vec3 across = cross(dy, normal);
  vec3 along = cross(normal, dx);
  vec3 t = across * ux.x + along * uy.x;
  vec3 b = across * ux.y + along * uy.y;
  float scale = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-12));
  float range = distance(cameraPosition, vPlace);
  float near = 1.0 - smoothstep(16.0, 70.0, range);
  vec2 tilt = texture(uRockNormal, vec3(vUv, vLayer)).rg * 2.0 - 1.0;
  vec3 facet = normalize(cross(dx, dy));
  facet *= sign(dot(facet, normal));
  normal = normalize(mix(normal, facet, vLayer > 1.5 ? 0.78 : 0.0));
  vec3 detailed = normalize(normal + (t * tilt.x + b * tilt.y) * scale * mix(0.35, 1.25, near));

  vec3 view = normalize(cameraPosition - vPlace);
  vec3 albedo = texture(uRockColor, vec3(vUv, vLayer)).rgb;
  float patches = textureLod(uNoise, vPlace.xz * 0.5 + vPlace.y * 0.31, 0.0).g;
  float strata = textureLod(uNoise, vec2(vPlace.y * 0.33 + patches * 0.12, 0.5), 0.0).g;
  albedo *= vTint * mix(0.78, 1.18, strata);
  if (vLayer > 1.5) albedo = mix(vec3(dot(albedo, vec3(0.35, 0.5, 0.15))) * vec3(1.02, 1.0, 0.94), albedo, 0.42);
  float lichen = smoothstep(0.5, 0.76, patches) * smoothstep(0.1, 0.72, detailed.y);
  if (uDusk > 0.5) albedo = mix(vec3(dot(albedo, vec3(0.35, 0.5, 0.15))), albedo, 0.5) * vec3(2.0, 1.82, 1.56);
  albedo = mix(albedo, vec3(0.07, 0.09, 0.028) * mix(0.7, 1.35, patches), lichen * mix(0.72, 0.16, uDusk));
  float run = smoothstep(0.52, 0.78, textureLod(uNoise, vec2(vLocal.x + vLocal.z, vLocal.y * 0.08) * 0.24, 0.0).g) * (1.0 - smoothstep(0.3, 0.8, normal.y));
  albedo *= mix(1.0, mix(0.6, 0.42, run), uFilm);
  float occlusion = mix(0.26, 1.0, smoothstep(-0.05, 0.75, vLocal.y)) * mix(1.0, 0.7, uCanopy);
  vec3 color = albedo * landLight(detailed, mix(1.0, 0.35, uCanopy)) * occlusion;
  vec3 broad = normalize(mix(normal, detailed, 0.45 * near));
  float fresnel = 0.03 + 0.42 * pow(1.0 - max(dot(broad, view), 0.0), 5.0);
  color += mix(uAmbientGround, uHorizon, smoothstep(-0.1, 0.6, reflect(-view, broad).y)) * fresnel * mix(0.3, 0.75, run) * uFilm * occlusion;

  outColor = vec4(applyStorm(color, vPlace), 1.0);
}
`;

const PLANT_SHADOW = /* glsl */ `
in vec2 vUv;
in vec4 vParts;
out vec4 outColor;
uniform sampler2D uSpray;

void main() {
  if (vParts.y > 0.5 && textureLod(uSpray, vUv, 1.0).a < 0.42) discard;

  outColor = vec4(1.0);
}
`;

const PLAIN_SHADOW = /* glsl */ `
out vec4 outColor;

void main() {
  outColor = vec4(1.0);
}
`;

const calm = { value: new Vector3() };

export const shadowOf = (material: ShaderMaterial, leafy: boolean): ShaderMaterial => {
  return new SkyMaterial({ glslVersion: GLSL3, vertexShader: material.vertexShader, fragmentShader: leafy ? PLANT_SHADOW : PLAIN_SHADOW, side: DoubleSide, uniforms: { ...material.uniforms, uWind: calm } });
};

export const viewHeight = { value: 1080 };
export const softEdges = { value: 1 };

export interface PlantTextures {
  spray: Texture;
  sprayData: Texture;
  bark: Texture;
  barkNormal: Texture;
}

export const createPlantMaterial = (textures: PlantTextures, low: Vector3, high: Vector3, supple: number, mossy: number, lying: number): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: PLANT_VERTEX.replace('in vec4 aData;', 'in vec4 aData;\n#define normal aNormal\nin vec4 aNormal;'),
    fragmentShader: PLANT_FRAGMENT,
    side: DoubleSide,
    uniforms: {
      ...atmosphere,
      uViewHeight: viewHeight,
      uFrame: frameIndex,
      uSoft: softEdges,
      uSpray: { value: textures.spray },
      uSprayData: { value: textures.sprayData },
      uBark: { value: textures.bark },
      uBarkNormal: { value: textures.barkNormal },
      uTintLow: { value: low },
      uTintHigh: { value: high },
      ...coverUniforms,
      uLying: { value: lying },
      uSupple: { value: supple },
      uMossy: { value: mossy },
    },
  });
};

export const createImpostorMaterial = (atlas: Texture, data: Texture, sizes: Vector2[], low: Vector3[], high: Vector3[], fade: Vector4): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: IMPOSTOR_VERTEX,
    fragmentShader: IMPOSTOR_FRAGMENT,
    side: DoubleSide,
    defines: { SNAG: Plant.Snag, KINDS: IMPOSTOR_COUNT, VIEWS: IMPOSTOR_VIEWS.toFixed(1), COLUMNS: IMPOSTOR_COLUMNS.toFixed(1), ROWS: IMPOSTOR_ROWS.toFixed(1) },
    uniforms: { ...atmosphere, uViewHeight: viewHeight, uFrame: frameIndex, uBorn: { value: 1 }, uSoft: softEdges, uMirror: { value: 0 }, uAtlas: { value: atlas }, uAtlasData: { value: data }, uSizes: { value: sizes }, uTintsLow: { value: low }, uTintsHigh: { value: high }, uFade: { value: fade } },
  });
};

export const createRockMaterial = (color: DataArrayTexture, normal: DataArrayTexture): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: ROCK_VERTEX,
    fragmentShader: ROCK_FRAGMENT,
    uniforms: { ...atmosphere, uRockColor: { value: color }, uRockNormal: { value: normal }, uFrame: frameIndex },
  });
};
