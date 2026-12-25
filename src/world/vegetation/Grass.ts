import { BufferAttribute, BufferGeometry, DoubleSide, GLSL3, Group, type Mesh, ShaderMaterial, type Texture, Vector4 } from 'three';
import { Random } from '../../core/math';
import { Quality } from '../../core/types';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, DITHER, atmosphere, frameIndex, SkyMaterial } from '../../render/atmosphere';
import { COVER, coverUniforms } from '../terrain/CoverMap';
import { LAND_LIGHT, MEADOW, SUN_REACH, VEIL, grid } from '../terrain/landLight';
import { COVERAGE, FEATHER, WIND, softEdges, viewHeight } from './foliageMaterial';
import { type BareTest, Scatter, type ScatterLevel, type ViewVolume } from './Scatter';
import { SPRAY_COLUMNS, Spray } from './treeBuilder';

const CELLS = /* glsl */ `
in vec4 iTile;
uniform vec4 uBody;
uniform vec4 uHead;

uint scramble(uint v) {
  v = (v ^ (v >> 16u)) * 0x45d9f3bu;
  v = (v ^ (v >> 16u)) * 0x45d9f3bu;

  return v ^ (v >> 16u);
}

vec4 cellHash(vec2 inner, uint seed) {
  uvec2 cell = uvec2(iTile.zw + inner + 0.5) & 32767u;
  uint h = scramble(cell.x * 73856093u ^ cell.y * 19349663u ^ seed);
  uint k = scramble(h + 0x9e3779b9u);

  return vec4(float(h & 65535u), float(h >> 16u), float(k & 65535u), float(k >> 16u)) / 65535.0;
}

vec2 trample(vec3 place, inout float height) {
  vec2 away = place.xz - uBody.xz;
  float reach = length(away);
  float press = uBody.w > 0.0 ? 1.0 - smoothstep(uBody.w * 0.4, uBody.w, reach) : 0.0;
  press *= 1.0 - smoothstep(0.6, 1.4, uBody.y - place.y);
  height *= 1.0 - press * 0.72;

  vec2 aside = place.xz - uHead.xz;
  float gap = length(aside);
  float laid = uHead.w > 0.0 ? 1.0 - smoothstep(uHead.w * 0.3, uHead.w, gap) : 0.0;
  laid *= 1.0 - smoothstep(0.45, 0.95, uHead.y - place.y);
  height *= 1.0 - laid * 0.7;

  return away / max(reach, 0.05) * press * 1.4 + aside / max(gap, 0.05) * laid * 1.7;
}
`;

const HIDE = 'gl_Position = vec4(0.0, 0.0, -3.0, 1.0);';

const BLADE_VERTEX = /* glsl */ `
in vec4 aBlade;
in vec4 aShape;
out vec3 vColor;
out vec3 vSun;
out vec3 vPlace;
out vec4 vVeil;
out float vCalm;
out vec2 vLeaf;
uniform float uPixel;
uniform float uKeep;
uniform vec4 uBand;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${VEIL}
${MEADOW}
${WIND}
${COVER}
${CELLS}

void main() {
  vec4 dice = cellHash(aShape.xy, SEED);
  vec2 spot = fract(aBlade.xy + dice.xy);
  vec2 heart = mix(vec2(0.25), vec2(0.75), dice.zw);
  vec2 pull = heart - spot;
  spot += pull * 0.66 * smoothstep(0.7, 0.0, length(pull));
  vec2 outward = spot - heart;
  vec2 root = iTile.xy + (aShape.xy + spot) * CELL;
  vec4 cover = coverAt(root);
  cover.b = max(cover.b, 0.0);
  vec3 ground = vec3(root.x, cover.r, root.y);
  float range = distance(ground, cameraPosition);
  float seed = fract(aBlade.z + dice.z);
  float rank = (aBlade.w + dice.w) / COUNT;
  float spread = max(1.0, range * uPixel);
  float keep = min(1.0, uKeep / max(range * range, 0.01));
  keep *= smoothstep(uBand.x, uBand.y, range) * (1.0 - smoothstep(uBand.z, uBand.w, range));
  keep *= mix(1.0, 0.24, cover.b) * smoothstep(0.02, 0.16, cover.g + (seed - 0.5) * 0.08) * step(0.012, cover.g);
  float grown = smoothstep(rank, rank * 1.7 + 0.03, keep);

  if (grown <= 0.0) {
    ${HIDE}
    vColor = vec3(0.0);
    vSun = vec3(0.0);
    vPlace = vec3(0.0);
    vVeil = vec4(0.0);
    vCalm = 1.0;
    vLeaf = vec2(0.0);
    return;
  }

  float under = step(fract(seed * 41.3), mix(0.52, 0.2, smoothstep(12.0, 40.0, range)));
  float species = textureLod(uNoise, root * ${grid(0.055)} + 0.19, 0.0).g;
  float tall = smoothstep(0.42, 0.62, species) * (1.0 - cover.b);
  float lodged = uDusk * smoothstep(0.46, 0.66, textureLod(uNoise, root * ${grid(0.031)} + 0.37, 0.0).g) * smoothstep(0.1, 0.34, cover.g);
  float lush = mix(1.0, smoothstep(0.3, 0.75, cover.g), uDusk);
  float heads = step(mix(0.7, 0.9 + 0.1 * smoothstep(8.0, 34.0, range), uDusk), fract(seed * 17.7)) * tall * lush * (1.0 - under) * (1.0 - lodged);
  float t = mix(aShape.z, 1.0 - (1.0 - aShape.z) * 0.64, heads * step(0.2, aShape.z));
  float height = (0.08 + cover.g * mix(0.26, 0.62, fract(seed * 5.7))) * mix(0.74, 1.22, dice.x) * mix(0.8, 1.26, tall) * mix(1.0, 1.3, heads) * mix(1.0, 0.42, under);
  height *= mix(1.0, mix(0.37, 0.68, cover.a) * mix(0.62, 1.7, dice.w * dice.w * dice.w) * mix(1.0, 1.12, lodged) * mix(1.0, 1.55, heads), uDusk);
  float angle = seed * 37.7 + dice.y * 6.283;
  vec2 out2 = normalize(vec2(cos(angle), sin(angle)) + outward * 2.6);
  vec2 press = trample(ground, height);
  vec2 sway = stormSway(root, seed, 1.0);
  vec2 bend = out2 * mix(mix(0.16, 0.34, uDusk), mix(0.78, 1.02, uDusk), fract(seed * 11.3)) * mix(1.15, 0.72, heads) * mix(1.0, 1.5, under) + sway * mix(0.7, 0.3, under) + press;

  if (lodged > 0.0) {
    float fallen = textureLod(uNoise, root * ${grid(0.052)} + 0.61, 0.0).g * 18.85;
    bend = mix(bend, vec2(cos(fallen), sin(fallen)) * mix(0.8, 1.1, fract(seed * 7.9)) + out2 * 0.42, lodged * 0.9);
  }

  if (uDusk > 0.5 && range < 45.0) {
    float tyre = min(-coverAt(root + bend * height * 0.62).b, -coverAt(root + bend * height * 0.28).b);
    float crushed = step(0.001, tyre) * smoothstep(0.47, 0.24, tyre);
    height *= 1.0 - 0.82 * crushed;
  }

  float amount = length(bend);
  bend *= min(1.0, 0.98 / max(amount, 0.001));
  amount = min(amount, 0.98);
  float curl = t * t;
  vCalm = calmness(min(length(sway) * 0.7, 0.98) * curl * height * 0.82 * swayRate(1.0), range);
  vec3 spine = vec3(bend.x * curl * height * 0.82, height * (t - 0.36 * amount * amount * curl), bend.y * curl * height * 0.82);
  vec3 place = ground + vec3(0.0, -0.03, 0.0) + spine;

  vec3 view = normalize(cameraPosition - place);
  vec3 across = normalize(cross(vec3(bend.x * t, 1.0, bend.y * t), view) + vec3(out2.y, 0.0, -out2.x) * 0.4);
  float ear = heads * smoothstep(0.62, 0.76, t) * (1.0 - smoothstep(0.94, 1.0, t));
  float wide = mix(0.003, 0.0058, fract(seed * 3.3)) * mix(1.0, 0.55, uDusk) * mix(1.0, 0.42, heads) * mix(1.0, 0.72, under);
  float width = (wide * (1.0 - t * t * 0.92) + ear * 0.0024) * spread * grown;
  width = max(width, range / (projectionMatrix[1][1] * uViewHeight) * (1.0 - t * 0.6) * grown);
  float close = distance(cameraPosition, place);
  width = min(width, 0.0004 + close * 0.011);
  place += across * aShape.w * width;
  vLeaf = vec2(aShape.w, 1.0 - smoothstep(0.25, 1.1, close));

  vec3 base = meadowColor(root, cover.a, cover.b);
  float straw = fract(seed * 23.1);
  vec3 albedo = base * mix(vec3(0.72, 0.86, 0.68), vec3(1.6, 1.44, 1.2), straw * straw) * mix(0.84, 1.14, dice.y);
  albedo = mix(albedo, vec3(0.23, 0.165, 0.085) * mix(0.8, 1.2, straw), max(ear * 0.8, heads * 0.45));
  albedo = mix(albedo, vec3(0.62, 0.4, 0.03), uDusk * step(0.965, fract(seed * 91.7)) * step(0.6, t) * step(range, 26.0));
  albedo *= mix(vec3(1.0), vec3(0.86, 0.8, 0.72), under * step(0.4, straw));
  albedo *= mix(1.0, 0.76, uFilm);
  vec3 normal = normalize(vec3(out2.x * 0.55, 0.85, out2.y * 0.55));
  float reach = ridgeReach(ground + vec3(0.0, height * t * 0.8 + 0.05, 0.0));
#ifdef CHASE
  gPlace = place;
#endif
  gSunlit = 0.0;
  float occlusion = mix(mix(0.17, 0.4, uDusk), 1.0, smoothstep(0.0, 0.8, t)) * mix(1.0, 0.62, cover.b);
  occlusion = mix(occlusion, mix(0.62, 0.42, cover.b), smoothstep(18.0, 90.0, range) * 0.7);
  float sunlit = dapple(root, cover.b) * occlusion;
  vec3 shaded = landLight(normal, sunlit) * occlusion + leafGlow(normal, view, sunlit) * t * 0.7;
  gSunlit = reach;
  vec3 light = landLight(normal, sunlit) * occlusion + leafGlow(normal, view, sunlit) * t * 0.7;
  float grazing = pow(1.0 - abs(dot(normal, view)), 4.0);
  vSun = albedo * (light - shaded) * mix(1.12, 1.7, uDusk);
  vColor = albedo * shaded * 1.12 + uAmbientSky * grazing * 0.02 * uFilm * occlusion;
  vPlace = place;
  vVeil = stormVeil(place);
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
}
`;

const FLAT_FRAGMENT = /* glsl */ `
in vec3 vColor;
in vec3 vSun;
in vec3 vPlace;
in vec4 vVeil;
in float vCalm;
in vec2 vLeaf;
out vec4 outColor;
${ATMOSPHERE_PARS}
${SUN_REACH}

void main() {
  float open = 1.0;
  if (uDusk > 0.5) open = propShade(vPlace);

  float fold = 1.0 - smoothstep(0.0, 0.2, abs(vLeaf.x));
  float fibre = 0.5 + 0.5 * sin(vLeaf.x * 21.0);
  float relief = 1.0 + vLeaf.y * (0.16 * vLeaf.x + 0.1 * (fibre - 0.5) - 0.34 * fold);
  outColor = vec4(mix(vVeil.rgb, (vColor + vSun * open) * relief, vVeil.a), vCalm);
}
`;

const LITTER_VERTEX = /* glsl */ `
in vec4 aBlade;
in vec4 aShape;
out vec3 vColor;
out vec4 vVeil;
out vec2 vLeaf;
flat out float vShown;
uniform vec4 uBand;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${VEIL}
${COVER}
${CELLS}

void main() {
  vec4 dice = cellHash(aShape.xy, 1297u);
  vec2 root = iTile.xy + (aShape.xy + fract(aBlade.xy + dice.xy)) * CELL;
  vec4 cover = coverAt(root);
  cover.b = max(cover.b, 0.0);
  vec3 ground = vec3(root.x, cover.r, root.y);
  float range = distance(ground, cameraPosition);
  float seed = fract(aBlade.z + dice.z);
  float drift = textureLod(uNoise, root * ${grid(0.13)} + 0.4, 0.0).g;
  float amount = max(cover.b, 0.16 * step(0.03, cover.g)) * mix(0.3, 1.0, smoothstep(0.35, 0.62, drift)) * (1.0 - uDusk);
  float shown = 1.0 - smoothstep(uBand.z, uBand.w, range * mix(0.7, 1.0, dice.w));

  if (shown < 0.02 || fract(seed * 13.7) > amount) {
    ${HIDE}
    vColor = vec3(0.0);
    vVeil = vec4(0.0);
    vLeaf = vec2(0.0);
    vShown = 0.0;
    return;
  }

  float turn = seed * 43.1;
  vec2 corner = aShape.zw;
  vec2 heading = vec2(cos(turn), sin(turn));
  float size = mix(0.013, 0.03, fract(seed * 5.1) * fract(seed * 19.3));
  vShown = shown;
  vec3 forward = normalize(vec3(heading.x, (fract(seed * 9.7) - 0.4) * 0.7, heading.y));
  vec3 across = normalize(vec3(-heading.y, (fract(seed * 15.1) - 0.5) * 0.7, heading.x));
  vec3 place = ground + vec3(0.0, 0.016 + 0.02 * fract(seed * 3.3), 0.0) + forward * corner.y * size * 1.5 + across * corner.x * size;
  place.y += corner.x * corner.x * size * 0.34;
  vec3 normal = normalize(cross(across, forward));
  normal *= sign(normal.y);
  float pick = fract(seed * 31.3);
  vec3 tone = pick < 0.4 ? vec3(0.125, 0.07, 0.03) : pick < 0.7 ? vec3(0.085, 0.045, 0.025) : pick < 0.84 ? vec3(0.17, 0.12, 0.038) : vec3(0.055, 0.038, 0.027);
  tone *= mix(0.7, 1.15, fract(seed * 71.0)) * mix(1.0, 0.72, uFilm);
#ifdef CHASE
  gPlace = place;
#endif
  gSunlit = ridgeReach(ground);
  float occlusion = mix(0.9, 0.62, cover.b);
  vColor = tone * landLight(normal, dapple(root, cover.b)) * occlusion;
  vVeil = stormVeil(place);
  vLeaf = corner;
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
}
`;

const LITTER_FRAGMENT = /* glsl */ `
in vec3 vColor;
in vec4 vVeil;
in vec2 vLeaf;
flat in float vShown;
out vec4 outColor;
${COVERAGE}
${DITHER}

void main() {
  if (dissolved(vShown)) discard;

  float along = vLeaf.y * 0.5 + 0.5;
  float outline = 0.86 * pow(max(sin(3.1416 * pow(along, 0.8)), 0.0), 0.72);
  settle(0.5 + (outline - abs(vLeaf.x)) * 0.9);
  float rib = 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.1, abs(vLeaf.x)));
  outColor = vec4(mix(vVeil.rgb, vColor * rib, vVeil.a), 1.0);
}
`;

const STONE_VERTEX = /* glsl */ `
in vec4 aBlade;
in vec4 aShape;
in vec3 aFacet;
out vec3 vColor;
out vec4 vVeil;
flat out float vShown;
uniform vec4 uBand;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${VEIL}
${COVER}
${CELLS}

void main() {
  vec4 dice = cellHash(aShape.xy, 1871u);
  vec2 root = iTile.xy + (aShape.xy + fract(aBlade.xy + dice.xy)) * CELL;
  vec4 cover = coverAt(root);
  float stony = clamp(-cover.b * 2.0 - 1.0, 0.0, 1.0);
  cover.b = max(cover.b, 0.0);
  vec3 ground = vec3(root.x, cover.r, root.y);
  float range = distance(ground, cameraPosition);
  float seed = fract(aBlade.z + dice.z);
  float bed = textureLod(uNoise, root * ${grid(0.09)} + 0.6, 0.0).g;
  float amount = mix(mix(0.22, 0.85, cover.a) * smoothstep(0.38, 0.66, bed), mix(0.07, 1.0, smoothstep(0.22, 0.72, stony)) * mix(0.25, 1.0, smoothstep(0.36, 0.6, bed)), uDusk) + 0.1 * cover.b;
  float shown = 1.0 - smoothstep(uBand.z, uBand.w, range * mix(0.62, 1.0, dice.w));

  vShown = shown;

  if (shown < 0.02 || cover.g < 0.03 * (1.0 - uDusk) || fract(seed * 13.7) > amount) {
    ${HIDE}
    vColor = vec3(0.0);
    vVeil = vec4(0.0);
    return;
  }

  float c = cos(seed * 41.0);
  float s = sin(seed * 41.0);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  float size = mix(0.014, mix(0.095, 0.115, uDusk), pow(fract(seed * 7.3), mix(3.0, 4.0, uDusk)));
  vec3 shape = vec3(1.0, mix(0.45, mix(0.8, 0.68, uDusk), fract(seed * 3.7)), mix(0.62, 1.0, fract(seed * 11.9)));
  vec3 local = turn * (position * shape) * size;
  vec3 normal = normalize(turn * (aFacet / shape));
  vec3 place = ground + local - vec3(0.0, size * mix(0.12, 0.34 * fract(seed * 17.3), uDusk), 0.0);
  float grime = textureLod(uNoise, (place.xz + place.y) * ${grid(1.9)} + seed, 0.0).b;
  float moss = smoothstep(0.5, 0.75, bed) * smoothstep(0.2, 0.9, normal.y) * 0.7;
  vec3 tone = mix(vec3(0.075, 0.068, 0.056), vec3(0.132, 0.124, 0.112), fract(seed * 29.0)) * mix(0.62, 1.3, grime) * mix(1.0, 0.56, uFilm);
  tone = mix(tone, vec3(0.045, 0.054, 0.018), max(moss, cover.b * 0.6 * step(0.1, normal.y)));
#ifdef CHASE
  gPlace = place;
#endif
  gSunlit = ridgeReach(place);
  if (uDusk > 0.5) tone = mix(tone * vec3(3.1, 2.75, 2.2), vec3(0.3, 0.245, 0.17), 0.45 * (1.0 - smoothstep(-0.1, 0.4, position.y)));
  float occlusion = mix(mix(0.22, 0.5, uDusk), 1.0, smoothstep(0.0, 0.62, position.y)) * mix(1.0, 0.65, cover.b);
  vColor = tone * landLight(normal, dapple(root, cover.b)) * occlusion;
  vec3 view = normalize(cameraPosition - place);
  vColor += uAmbientSky * uFilm * 0.16 * pow(1.0 - max(dot(normal, view), 0.0), 4.0) * max(normal.y, 0.0) * occlusion;
  vVeil = stormVeil(place);
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
}
`;

const STONE_FRAGMENT = /* glsl */ `
in vec3 vColor;
in vec4 vVeil;
flat in float vShown;
out vec4 outColor;
${DITHER}

void main() {
  if (dissolved(vShown)) discard;

  outColor = vec4(mix(vVeil.rgb, vColor, vVeil.a), 1.0);
}
`;

const FERN_VERTEX = /* glsl */ `
in vec4 aBlade;
in vec4 aShape;
in vec2 aFrond;
out vec2 vUv;
out vec4 vVeil;
out vec3 vTone;
out float vCalm;
flat out float vShown;
uniform vec4 uBand;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${VEIL}
${WIND}
${COVER}
${CELLS}

void main() {
  vec4 dice = cellHash(aShape.xy, 613u);
  vec2 root = iTile.xy + (aShape.xy + fract(aBlade.xy + dice.xy)) * CELL;
  vec4 cover = coverAt(root);
  cover.b = max(cover.b, 0.0);
  vec3 ground = vec3(root.x, cover.r, root.y);
  float range = distance(ground, cameraPosition);
  float clump = textureLod(uNoise, root * ${grid(0.043)} + 0.7, 0.0).g;
  float lot = fract(dice.z + aBlade.w * 0.618);
  float wanted = smoothstep(0.4, 0.6, clump) * smoothstep(0.35, 0.9, cover.b) * 0.86;
  float shown = 1.0 - smoothstep(uBand.z, uBand.w, range * mix(0.62, 1.0, dice.w));
  float size = mix(0.42, 0.98, fract(lot * 7.7)) * smoothstep(0.04, 0.2, cover.g);
  vShown = shown;

  if (lot > wanted || size < 0.04 || shown < 0.02) {
    ${HIDE}
    vUv = vec2(0.0);
    vVeil = vec4(0.0);
    vTone = vec3(0.0);
    vCalm = 1.0;
    return;
  }

  float t = aFrond.y;
  float seed = fract(aShape.w + dice.y);
  float angle = aShape.z + dice.x * 6.283 + (seed - 0.5) * 0.5;
  vec2 out2 = vec2(cos(angle), sin(angle));
  vec3 across = vec3(-out2.y, 0.0, out2.x);
  float reach = size * mix(0.72, 1.12, fract(seed * 7.7));
  float lift = mix(0.62, 1.15, fract(seed * 3.9));
  vec2 press = trample(ground, reach);
  vec2 breeze = stormSway(root, seed, 1.0) * 0.3;
  vec2 sway = breeze + press;
  vCalm = calmness(length(breeze) * t * t * reach * 0.5 * swayRate(1.0), range);
  vec3 local = vec3(out2.x, 0.0, out2.y) * reach * (0.34 * t + 0.62 * t * t) + vec3(0.0, reach * (lift * t - (lift * 0.92) * t * t), 0.0);
  local.xz += sway * t * t * reach * 0.5;
  local += across * aFrond.x * reach * FROND;
  local.y -= abs(aFrond.x) * reach * 0.05;
  vec3 place = ground + local - vec3(0.0, 0.02, 0.0);
  float under = coverAt(place.xz).r + 0.015;
  place.y = max(place.y + (under - ground.y) * t * t, under);
  vec3 normal = normalize(vec3(out2.x * (0.9 * t - 0.4), 1.0, out2.y * (0.9 * t - 0.4)) + across * aFrond.x * 0.35);
  vec3 view = normalize(cameraPosition - place);
  float rusty = smoothstep(0.5, 0.95, dice.z * 0.6 + seed * 0.5);
  vec3 tone = mix(vec3(0.86, 0.96, 0.74), vec3(1.6, 1.0, 0.56), rusty) * mix(1.0, 0.76, uFilm);
#ifdef CHASE
  gPlace = place;
#endif
  float occlusion = mix(0.24, 0.92, smoothstep(0.0, 0.6, t));
  float sunlit = dapple(root, cover.b);
  vTone = tone * (landLight(normal, sunlit) * occlusion + leafGlow(normal, view, sunlit) * 0.6 * t);
  vVeil = stormVeil(place);
  vUv = vec2((FERN_COLUMN + mix(0.01, 0.99, aFrond.x * 0.5 + 0.5)) / SHEET, 1.0 - (FERN_ROW + 1.0 - mix(0.01, 0.99, t)) / SHEET);
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
}
`;

const HERB_VERTEX = /* glsl */ `
in vec4 aBlade;
in vec4 aShape;
in vec2 aFrond;
out vec2 vUv;
out vec4 vVeil;
out vec3 vTone;
out float vCalm;
flat out float vShown;
uniform vec4 uBand;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${VEIL}
${WIND}
${COVER}
${CELLS}

void main() {
  vec4 dice = cellHash(aShape.xy, 911u);
  vec2 root = iTile.xy + (aShape.xy + fract(aBlade.xy + dice.xy)) * CELL;
  vec4 cover = coverAt(root);
  cover.b = max(cover.b, 0.0);
  vec3 ground = vec3(root.x, cover.r, root.y);
  float range = distance(ground, cameraPosition);
  float clump = textureLod(uNoise, root * ${grid(0.043)} + 0.7, 0.0).g;
  float lot = fract(dice.z + aBlade.w * 0.618);
  float shown = 1.0 - smoothstep(uBand.z, uBand.w, range * mix(0.55, 1.0, dice.w));
  shown *= 1.0 - smoothstep(0.42, 0.72, (cameraPosition.y - ground.y) / max(range, 0.1));
  float size = cover.g * mix(0.7, 1.12, fract(lot * 9.1));
  bool drop = clump < 0.42 + lot * 0.2 || lot < cover.b * 0.85;
  vShown = shown;

  if (drop || size < 0.12 || shown < 0.02) {
    ${HIDE}
    vUv = vec2(0.0);
    vVeil = vec4(0.0);
    vTone = vec3(0.0);
    vCalm = 1.0;
    return;
  }

  float pick = fract(lot * 5.3);
  float kind = pick < 0.72 ? ${Spray.Stalk.toFixed(1)} : pick < 0.88 ? ${Spray.Bare.toFixed(1)} : ${Spray.ThornA.toFixed(1)};
  vec2 cell = vec2(mod(kind, SHEET), floor(kind / SHEET));
  float foot = kind == ${Spray.Stalk.toFixed(1)} ? 0.43 : 0.01;
  vUv = vec2((cell.x + mix(0.01, 0.99, aFrond.x * 0.5 + 0.5)) / SHEET, 1.0 - (cell.y + 1.0 - mix(foot, 0.99, aFrond.y)) / SHEET);
  vec3 tone = kind == ${Spray.Stalk.toFixed(1)} ? vec3(0.86, 0.8, 0.68) : kind == ${Spray.Bare.toFixed(1)} ? vec3(1.25, 0.98, 0.72) : vec3(1.05, 1.0, 0.8);
  tone *= mix(0.72, 1.18, fract(lot * 13.1));
  float tall = size;
  trample(ground, tall);
  float angle = dice.w * 6.283 + aShape.z * 1.5708;
  vec3 across = vec3(cos(angle), 0.0, -sin(angle));

  if (aShape.w > 0.5) {
    vec3 toward = cameraPosition - ground;
    across = normalize(vec3(toward.z, 0.0, -toward.x));
  }

  vec2 sway = stormSway(root, dice.x, 1.0);
  float strength = min(1.0, 0.5 / max(length(sway), 0.01));
  vCalm = calmness(length(sway) * strength * aFrond.y * aFrond.y * tall * 0.62 * swayRate(1.0), range);
  vec3 place = ground + across * aFrond.x * tall * 0.5;
  place.y = mix(coverAt(place.xz).r, ground.y, aFrond.y) + aFrond.y * tall - 0.02;
  place.xz += sway * strength * aFrond.y * aFrond.y * tall * 0.62;
  place.y -= dot(sway, sway) * strength * strength * aFrond.y * tall * 0.22;

  vec3 view = normalize(cameraPosition - place);
#ifdef CHASE
  gPlace = place;
#endif
  gSunlit = ridgeReach(ground + vec3(0.0, aFrond.y * tall, 0.0));
  float occlusion = mix(0.3, 1.0, smoothstep(0.0, 0.6, aFrond.y)) * mix(1.0, 0.62, cover.b);
  vec3 normal = normalize(vec3(sway.x * 0.2, 1.0, sway.y * 0.2) + cross(across, vec3(0.0, 1.0, 0.0)) * 0.3);
  float sunlit = dapple(root, cover.b) * occlusion;
  vTone = tone * (landLight(normal, sunlit) * occlusion + leafGlow(normal, view, sunlit) * aFrond.y * 0.6) * mix(1.0, 0.76, uFilm) * 1.1;
  vVeil = stormVeil(place);
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
}
`;

const CARD_FRAGMENT = /* glsl */ `
in vec2 vUv;
in vec4 vVeil;
in vec3 vTone;
in float vCalm;
flat in float vShown;
out vec4 outColor;
uniform sampler2D uCard;
${DITHER}
${FEATHER}

void main() {
  if (dissolved(vShown)) discard;

  vec4 card = texture(uCard, vUv, -0.5);
  if (card.a < feather(smoothstep(1.5, 5.0, length(fwidth(vUv)) * 2048.0) * 0.8)) discard;
  outColor = vec4(mix(vVeil.rgb, card.rgb * vTone, vVeil.a), vCalm);
}
`;

interface Sheaf {
  blade: number[];
  shape: number[];
  index: number[];
}

const spotOf = (i: number): [number, number] => [(0.5 + i * 0.7548776662) % 1, (0.5 + i * 0.569840291) % 1];

const geometryOf = (attributes: Record<string, [number[], number]>, index: number[]): BufferGeometry => {
  const geometry = new BufferGeometry();

  for (const [name, [list, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
  }

  const count = attributes.aBlade[0].length / 4;
  if (!attributes.position) geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setIndex(index);

  return geometry;
};

const eachCell = (side: number, count: number, visit: (cx: number, cz: number, i: number, x: number, y: number, seed: number) => void): void => {
  const seeds = new Random(5151);
  const table = Array.from({ length: count }, (_, i) => [...spotOf(i), seeds.next()]);

  for (let cz = 0; cz < side; cz++) {
    for (let cx = 0; cx < side; cx++) {
      table.forEach(([x, y, seed], i) => visit(cx, cz, i, x, y, seed));
    }
  }
};

const bladeTile = (side: number, count: number, steps: readonly number[]): BufferGeometry => {
  const sheaf: Sheaf = { blade: [], shape: [], index: [] };

  eachCell(side, count, (cx, cz, i, x, y, seed) => {
    const base = sheaf.blade.length / 4;

    for (const t of steps) {
      sheaf.blade.push(x, y, seed, i, x, y, seed, i);
      sheaf.shape.push(cx, cz, t, -1, cx, cz, t, 1);
    }

    sheaf.blade.push(x, y, seed, i);
    sheaf.shape.push(cx, cz, 1, 0);

    for (let k = 0; k < steps.length - 1; k++) {
      const a = base + k * 2;
      sheaf.index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }

    const last = base + (steps.length - 1) * 2;
    sheaf.index.push(last, last + 1, last + 2);
  });

  return geometryOf({ aBlade: [sheaf.blade, 4], aShape: [sheaf.shape, 4] }, sheaf.index);
};

const litterTile = (side: number, count: number): BufferGeometry => {
  const sheaf: Sheaf = { blade: [], shape: [], index: [] };

  eachCell(side, count, (cx, cz, i, x, y, seed) => {
    const base = sheaf.blade.length / 4;

    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      sheaf.blade.push(x, y, seed, i);
      sheaf.shape.push(cx, cz, u, v);
    }

    sheaf.index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  });

  return geometryOf({ aBlade: [sheaf.blade, 4], aShape: [sheaf.shape, 4] }, sheaf.index);
};

const STONE_CORNERS = 7;

const stoneTile = (side: number, count: number): BufferGeometry => {
  const sheaf: Sheaf = { blade: [], shape: [], index: [] };
  const position: number[] = [];
  const facet: number[] = [];
  const random = new Random(77);

  eachCell(side, count, (cx, cz, i, x, y, seed) => {
    const rings = [
      { y: -0.35, r: 0.92 },
      { y: 0.2, r: 1 },
      { y: 0.62, r: 0.62 },
    ];
    const points: number[][] = [];

    for (const { y: level, r } of rings) {
      for (let k = 0; k < STONE_CORNERS; k++) {
        const angle = ((k + level) / STONE_CORNERS) * Math.PI * 2;
        const reach = r * random.range(0.78, 1.12);
        points.push([Math.cos(angle) * reach, level + random.range(-0.09, 0.09), Math.sin(angle) * reach]);
      }
    }

    points.push([random.range(-0.15, 0.15), 0.74, random.range(-0.15, 0.15)]);

    const face = (a: number, b: number, c: number): void => {
      const [p, q, r] = [points[a], points[b], points[c]];
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const length = Math.hypot(n[0], n[1], n[2]) || 1;
      const base = sheaf.blade.length / 4;

      for (const corner of [p, q, r]) {
        const round = Math.hypot(corner[0], corner[1], corner[2]) || 1;
        sheaf.blade.push(x, y, seed, i);
        sheaf.shape.push(cx, cz, 0, 0);
        position.push(corner[0], corner[1], corner[2]);
        facet.push((n[0] / length) * 0.7 + (corner[0] / round) * 0.3, (n[1] / length) * 0.7 + (corner[1] / round) * 0.3, (n[2] / length) * 0.7 + (corner[2] / round) * 0.3);
      }

      sheaf.index.push(base, base + 1, base + 2);
    };

    for (let ring = 0; ring < 2; ring++) {
      for (let k = 0; k < STONE_CORNERS; k++) {
        const a = ring * STONE_CORNERS + k;
        const b = ring * STONE_CORNERS + ((k + 1) % STONE_CORNERS);
        face(a, a + STONE_CORNERS, b);
        face(b, a + STONE_CORNERS, b + STONE_CORNERS);
      }
    }

    for (let k = 0; k < STONE_CORNERS; k++) {
      face(STONE_CORNERS * 2 + k, STONE_CORNERS * 3, STONE_CORNERS * 2 + ((k + 1) % STONE_CORNERS));
    }
  });

  return geometryOf({ aBlade: [sheaf.blade, 4], aShape: [sheaf.shape, 4], position: [position, 3], aFacet: [facet, 3] }, sheaf.index);
};

const fernTile = (side: number, count: number, fronds: number, segments: number): BufferGeometry => {
  const sheaf: Sheaf = { blade: [], shape: [], index: [] };
  const frond: number[] = [];
  const random = new Random(409);

  eachCell(side, count, (cx, cz, i, x, y, seed) => {
    for (let k = 0; k < fronds; k++) {
      const angle = (k / fronds) * Math.PI * 2 + random.range(-0.2, 0.2);
      const phase = random.next();

      for (let step = 0; step <= segments; step++) {
        const base = sheaf.blade.length / 4;
        sheaf.blade.push(x, y, seed, i, x, y, seed, i);
        sheaf.shape.push(cx, cz, angle, phase, cx, cz, angle, phase);
        frond.push(-1, step / segments, 1, step / segments);
        if (step < segments) sheaf.index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
    }
  });

  return geometryOf({ aBlade: [sheaf.blade, 4], aShape: [sheaf.shape, 4], aFrond: [frond, 2] }, sheaf.index);
};

const herbTile = (side: number, count: number, planes: number): BufferGeometry => {
  const sheaf: Sheaf = { blade: [], shape: [], index: [] };
  const frond: number[] = [];

  eachCell(side, count, (cx, cz, i, x, y, seed) => {
    for (let plane = 0; plane < planes; plane++) {
      for (const step of [0, 0.5, 1]) {
        const base = sheaf.blade.length / 4;
        sheaf.blade.push(x, y, seed, i, x, y, seed, i);
        sheaf.shape.push(cx, cz, plane, planes === 1 ? 1 : 0, cx, cz, plane, planes === 1 ? 1 : 0);
        frond.push(-1, step, 1, step);
        if (step < 1) sheaf.index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
    }
  });

  return geometryOf({ aBlade: [sheaf.blade, 4], aShape: [sheaf.shape, 4], aFrond: [frond, 2] }, sheaf.index);
};

interface Density {
  blades: number;
  near: number;
  reach: number;
  herbs: number;
  ferns: number;
  litter: number;
  stones: number;
}

const DENSITY: Record<Quality, Density> = {
  [Quality.Low]: { blades: 28, near: 2.7, reach: 56, herbs: 28, ferns: 16, litter: 6, stones: 7 },
  [Quality.Medium]: { blades: 60, near: 3.6, reach: 84, herbs: 56, ferns: 32, litter: 11, stones: 16 },
  [Quality.High]: { blades: 90, near: 4.4, reach: 108, herbs: 78, ferns: 46, litter: 15, stones: 20 },
  [Quality.Ultra]: { blades: 124, near: 5.5, reach: 116, herbs: 100, ferns: 62, litter: 21, stones: 28 },
};

const NEAR_CELL = 0.5;
const FAR_CELL = 2;
const FAR_COUNT = 26;
const BLADE_LAYERS = 2;

export interface GrassTextures {
  spray: Texture;
}

export class Grass {
  readonly group = new Group();
  readonly body = { value: new Vector4(0, 0, 0, 0) };
  readonly head = { value: new Vector4(0, 0, 0, 0) };
  bare: BareTest | null = null;

  private readonly pixel = { value: 0.18 };
  private layers: Scatter[] = [];
  private fernLayer = 0;

  constructor(private readonly textures: GrassTextures) {}

  private material(vertexShader: string, fragmentShader: string, cell: number, band: Vector4, uniforms: Record<string, { value: unknown }> = {}, defines: Record<string, string> = {}): ShaderMaterial {
    const sheet = { SHEET: SPRAY_COLUMNS.toFixed(1), FERN_COLUMN: (Spray.Fern % SPRAY_COLUMNS).toFixed(1), FERN_ROW: Math.floor(Spray.Fern / SPRAY_COLUMNS).toFixed(1) };

    return new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader,
      fragmentShader,
      side: DoubleSide,
      defines: { ...sheet, CELL: cell.toFixed(2), ...defines },
      uniforms: { ...atmosphere, ...coverUniforms, uViewHeight: viewHeight, uFrame: frameIndex, uSoft: softEdges, uBody: this.body, uHead: this.head, uBand: { value: band }, ...uniforms },
    });
  }

  private add(cell: number, near: number, radius: number, levels: ScatterLevel[], material: ShaderMaterial, order: number): void {
    const scatter = new Scatter(cell, near, radius, levels, material, order);
    this.layers.push(scatter);
    this.group.add(...(scatter.meshes as Mesh[]));
  }

  setQuality(quality: Quality, viewDistance: number): void {
    for (const layer of this.layers.splice(0)) {
      this.group.remove(...layer.meshes);
      layer.dispose();
    }

    const { blades, near, reach, herbs, ferns, litter, stones } = DENSITY[quality];
    const far = Math.min(116, reach * Math.min(1.3, Math.max(0.7, viewDistance)));
    const density = blades / NEAR_CELL ** 2;
    const share = near * near;
    this.pixel.value = 1 / near;

    const fromCount = (count: number, cell: number): number => near / Math.sqrt(count / cell ** 2 / density);
    const level = (size: number, cell: number, count: number, first: number, steps: readonly number[]): ScatterLevel => ({ size, from: first, geometry: bladeTile(size / cell, count, steps) });
    const counts = [0.44, 0.2, 0.085, 0.034].map((part) => Math.max(1, Math.round(blades * part)));
    const cross = fromCount(FAR_COUNT, FAR_CELL);
    this.add(
      NEAR_CELL,
      0,
      cross * 1.32,
      [
        level(1, NEAR_CELL, blades, 0, [0, 0.36, 0.66, 0.88]),
        level(2, NEAR_CELL, blades, 2.6, [0, 0.42, 0.78]),
        level(2, NEAR_CELL, counts[0], fromCount(counts[0], NEAR_CELL), [0, 0.6]),
        level(4, NEAR_CELL, counts[1], fromCount(counts[1], NEAR_CELL), [0, 0.6]),
        level(4, NEAR_CELL, counts[2], fromCount(counts[2], NEAR_CELL), [0, 0.6]),
        level(8, NEAR_CELL, counts[3], fromCount(counts[3], NEAR_CELL), [0, 0.6]),
      ],
      this.material(BLADE_VERTEX, FLAT_FRAGMENT, NEAR_CELL, new Vector4(-2, -1, cross * 0.98, cross * 1.3), { uPixel: this.pixel, uKeep: { value: share } }, { COUNT: blades.toFixed(1), SEED: '77u' }),
      -1,
    );

    const sparse = [FAR_COUNT, 11, 5];
    this.add(
      FAR_CELL,
      cross * 0.96,
      far,
      [
        level(8, FAR_CELL, sparse[0], 0, [0, 0.6]),
        level(8, FAR_CELL, sparse[1], fromCount(sparse[1], FAR_CELL), [0, 0.6]),
        level(16, FAR_CELL, sparse[2], fromCount(sparse[2], FAR_CELL), [0, 0.6]),
      ],
      this.material(
        BLADE_VERTEX,
        FLAT_FRAGMENT,
        FAR_CELL,
        new Vector4(cross * 0.96, cross * 1.28, far * 0.74, far),
        { uPixel: this.pixel, uKeep: { value: (share * density) / (FAR_COUNT / FAR_CELL ** 2) } },
        { COUNT: FAR_COUNT.toFixed(1), SEED: '79u' },
      ),
      -1,
    );

    this.add(
      2,
      0,
      herbs,
      [
        { size: 8, from: 0, geometry: herbTile(4, 2, 2) },
        { size: 8, from: 26, geometry: herbTile(4, 2, 1) },
      ],
      this.material(HERB_VERTEX, CARD_FRAGMENT, 2, new Vector4(0, 0, herbs * 0.6, herbs), { uCard: { value: this.textures.spray } }),
      -1,
    );
    this.fernLayer = this.layers.length;
    this.add(
      2,
      0,
      ferns,
      [
        { size: 4, from: 0, geometry: fernTile(2, 2, quality >= Quality.High ? 14 : 10, quality >= Quality.High ? 4 : 3) },
        { size: 4, from: 11, geometry: fernTile(2, 2, 8, 2) },
      ],
      this.material(FERN_VERTEX, CARD_FRAGMENT, 2, new Vector4(0, 0, ferns * 0.6, ferns), { uCard: { value: this.textures.spray } }, { FROND: '0.155' }),
      -1,
    );
    this.add(0.5, 0, litter, [{ size: 4, from: 0, geometry: litterTile(8, [5, 8, 11, 14][quality]) }], this.material(LITTER_VERTEX, LITTER_FRAGMENT, 0.5, new Vector4(0, 0, litter * 0.55, litter)), -1);
    this.add(1, 0, stones, [{ size: 4, from: 0, geometry: stoneTile(4, 2) }], this.material(STONE_VERTEX, STONE_FRAGMENT, 1, new Vector4(0, 0, stones * 0.55, stones)), -1);
  }

  update(view: ViewVolume, originX: number, originZ: number, wooded: boolean): void {
    this.layers.forEach((layer, i) => {
      layer.bare = i < BLADE_LAYERS ? this.bare : null;

      if (i === this.fernLayer && !wooded) {
        layer.rest();
      } else {
        layer.select(view, originX, originZ);
      }
    });
  }
}
